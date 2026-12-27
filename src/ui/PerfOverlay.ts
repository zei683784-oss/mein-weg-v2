import { ENGINE_LIMITS } from '../data/constants';
import type { EventBus, PerfStatsPayload } from '../core/EventBus';
import type { StateStore } from '../core/StateStore';

/**
 * Lightweight DOM performance overlay (FPS / Draw Calls / Triangles)
 * plus toggle and Fullscreen controls, strictly honoring safe-area insets.
 */
export class PerfOverlay {
  private readonly root: HTMLElement;
  private readonly statsPanel: HTMLElement;
  private readonly fpsValue: HTMLSpanElement;
  private readonly drawCallsValue: HTMLSpanElement;
  private readonly trianglesValue: HTMLSpanElement;
  private readonly toggleButton: HTMLButtonElement;
  private readonly fullscreenButton: HTMLButtonElement;
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];
  private readonly onFullscreenChangeBound: () => void;

  public constructor(
    mountTarget: HTMLElement,
    eventBus: EventBus,
    stateStore: StateStore,
  ) {
    this.eventBus = eventBus;
    this.stateStore = stateStore;

    this.root = document.createElement('div');
    this.root.className = 'hud-overlay';

    const topBar = document.createElement('div');
    topBar.className = 'hud-top-bar';

    const controlsGroup = document.createElement('div');
    controlsGroup.className = 'hud-controls-group';

    this.toggleButton = document.createElement('button');
    this.toggleButton.type = 'button';
    this.toggleButton.className = 'hud-btn';
    this.toggleButton.setAttribute('aria-label', 'إظهار أو إخفاء لوحة الأداء');
    this.toggleButton.addEventListener('click', this.handleToggleClick);

    this.fullscreenButton = document.createElement('button');
    this.fullscreenButton.type = 'button';
    this.fullscreenButton.className = 'hud-btn';
    this.fullscreenButton.setAttribute('aria-label', 'تبديل وضع ملء الشاشة');
    this.fullscreenButton.addEventListener('click', this.handleFullscreenClick);

    controlsGroup.append(this.toggleButton, this.fullscreenButton);

    const badge = document.createElement('div');
    badge.className = 'hud-stage-badge';
    badge.innerHTML = 'غرفة <bdi>WG</bdi> — <bdi>Step 1.1</bdi>';

    topBar.append(badge, controlsGroup);

    this.statsPanel = document.createElement('aside');
    this.statsPanel.className = 'perf-panel';
    this.statsPanel.setAttribute('aria-label', 'مؤشرات الأداء');

    const fpsRow = this.createStatRow('الإطارات (<bdi>FPS</bdi>)');
    this.fpsValue = fpsRow.value;

    const drawsRow = this.createStatRow('الرسم (<bdi>Draw Calls</bdi>)');
    this.drawCallsValue = drawsRow.value;

    const trisRow = this.createStatRow('المثلثات (<bdi>Tris</bdi>)');
    this.trianglesValue = trisRow.value;

    this.statsPanel.append(fpsRow.row, drawsRow.row, trisRow.row);
    this.root.append(topBar, this.statsPanel);
    mountTarget.appendChild(this.root);

    this.onFullscreenChangeBound = (): void => {
      this.syncFullscreenLabel();
    };
    document.addEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.syncFullscreenLabel();

    this.unsubs.push(
      this.stateStore.select(
        (state) => state.settings.showPerfOverlay,
        (visible) => {
          this.statsPanel.hidden = !visible;
          this.toggleButton.textContent = visible ? 'إخفاء الأداء' : 'عرض الأداء';
        },
      ),
      this.eventBus.on('perf:toggle', () => {
        this.stateStore.togglePerfOverlay();
      }),
      this.eventBus.on('perf:stats', (stats) => {
        this.renderStats(stats);
      }),
      this.eventBus.on('fullscreen:toggle', () => {
        this.toggleFullscreen();
      }),
    );
  }

  private createStatRow(labelHtml: string): {
    readonly row: HTMLDivElement;
    readonly value: HTMLSpanElement;
  } {
    const row = document.createElement('div');
    row.className = 'perf-row';

    const label = document.createElement('span');
    label.className = 'perf-label';
    label.innerHTML = labelHtml;

    const valueBdi = document.createElement('bdi');
    const value = document.createElement('span');
    value.className = 'perf-value';
    value.textContent = '—';
    valueBdi.appendChild(value);

    row.append(label, valueBdi);
    return { row, value };
  }

  private renderStats(stats: PerfStatsPayload): void {
    this.fpsValue.textContent = String(stats.fps);
    this.fpsValue.classList.toggle('perf-warn', stats.fps < ENGINE_LIMITS.targetFps);
    this.fpsValue.classList.toggle('perf-ok', stats.fps >= ENGINE_LIMITS.targetFps);

    this.drawCallsValue.textContent = `${String(stats.drawCalls)} / ${String(ENGINE_LIMITS.maxDrawCalls)}`;
    this.drawCallsValue.classList.toggle(
      'perf-warn',
      stats.drawCalls > ENGINE_LIMITS.maxDrawCalls,
    );

    this.trianglesValue.textContent = `${stats.triangles.toLocaleString('en-US')} / ${ENGINE_LIMITS.maxTriangles.toLocaleString('en-US')}`;
    this.trianglesValue.classList.toggle(
      'perf-warn',
      stats.triangles > ENGINE_LIMITS.maxTriangles,
    );
  }

  private syncFullscreenLabel(): void {
    const isFullscreen = document.fullscreenElement !== null;
    this.fullscreenButton.innerHTML = isFullscreen
      ? 'إنهاء <bdi>Fullscreen</bdi>'
      : '<bdi>Fullscreen</bdi>';
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement !== null) {
      document.exitFullscreen().catch((error: unknown) => {
        console.warn('Exit fullscreen rejected:', error);
      });
      return;
    }

    const target = document.documentElement;
    if (typeof target.requestFullscreen === 'function') {
      target.requestFullscreen({ navigationUI: 'hide' }).catch((error: unknown) => {
        console.warn('Fullscreen request rejected:', error);
      });
    }
  }

  private readonly handleToggleClick = (): void => {
    this.eventBus.emit('perf:toggle');
  };

  private readonly handleFullscreenClick = (): void => {
    this.eventBus.emit('fullscreen:toggle');
  };

  public dispose(): void {
    this.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.fullscreenButton.removeEventListener('click', this.handleFullscreenClick);
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.root.remove();
  }
}
