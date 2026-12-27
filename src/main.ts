import './styles/main.css';
import { Engine } from './core/Engine';
import { EventBus } from './core/EventBus';
import { GameLoop } from './core/GameLoop';
import { SceneManager } from './core/SceneManager';
import { StateStore } from './core/StateStore';
import { BootTestScene } from './scenes/BootTestScene';
import { WgRoomScene } from './scenes/WgRoomScene';
import { PerfOverlay } from './ui/PerfOverlay';

function bootstrap(): void {
  const appRoot = document.getElementById('app');
  if (!appRoot) {
    throw new Error('Missing #app mount element');
  }

  const viewportLayer = document.createElement('div');
  viewportLayer.className = 'viewport-layer';
  appRoot.appendChild(viewportLayer);

  const eventBus = new EventBus();
  const stateStore = new StateStore();
  const engine = new Engine(viewportLayer);
  const sceneManager = new SceneManager(engine, eventBus, stateStore);
  const perfOverlay = new PerfOverlay(appRoot, eventBus, stateStore);

  sceneManager.register('boot', () => new BootTestScene());
  sceneManager.register('wg-room', () => new WgRoomScene());
  engine.setResizeHandler((width, height) => {
    sceneManager.resize(width, height);
  });

  const gameLoop = new GameLoop(eventBus, {
    onUpdate: (dtSeconds) => {
      sceneManager.update(dtSeconds);
    },
    onPerfSample: (fps) => {
      const renderStats = sceneManager.getRenderStats();
      eventBus.emit('perf:stats', {
        fps,
        drawCalls: renderStats.drawCalls,
        triangles: renderStats.triangles,
      });
    },
  });

  eventBus.emit('scene:request', { sceneId: 'wg-room' });
  gameLoop.start();

  window.addEventListener(
    'pagehide',
    () => {
      gameLoop.dispose();
      perfOverlay.dispose();
      sceneManager.dispose();
      engine.dispose();
      eventBus.clear();
      stateStore.clearListeners();
    },
    { once: true },
  );
}

bootstrap();
