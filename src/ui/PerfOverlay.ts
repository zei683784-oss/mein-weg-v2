import { ENGINE_LIMITS } from '../data/constants';
import type { EventBus, PerfStatsPayload } from '../core/EventBus';
import type { StateStore } from '../core/StateStore';

/**
 * Lightweight toggleable performance stats panel mounted inside HudRoot.
 */
export class PerfOverlay {
  private readonly statsPanel: HTMLElement;
  private readonly fpsValue: HTMLSpanElement;
  private readonly drawCallsValue: HTMLSpanElement;
  private readonly trianglesValue: HTMLSpanElement;
  private readonly unsubs: (() => void)[] = [];

  public constructor(
    mountTarget: HTMLElement,
    eventBus: EventBus,
    stateStore: StateStore,
  ) {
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
    mountTarget.appendChild(this.statsPanel);

    this.unsubs.push(
      stateStore.select(
        (state) => state.settings.showPerfOverlay,
        (visible) => {
          this.statsPanel.hidden = !visible;
        },
      ),
      eventBus.on('perf:toggle', () => {
        stateStore.togglePerfOverlay();
      }),
      eventBus.on('perf:stats', (stats) => {
        this.renderStats(stats);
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

  public dispose(): void {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.statsPanel.remove();
  }
}
