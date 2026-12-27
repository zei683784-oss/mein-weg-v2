import './styles/main.css';
import { Engine } from './core/Engine';
import { EventBus } from './core/EventBus';
import { GameLoop } from './core/GameLoop';
import { InputManager } from './core/InputManager';
import { SceneManager } from './core/SceneManager';
import { StateStore } from './core/StateStore';
import { BootTestScene } from './scenes/BootTestScene';
import { WgRoomScene } from './scenes/WgRoomScene';
import { RepairSystem } from './systems/RepairSystem';
import { HudRoot } from './ui/HudRoot';
import { TouchControls } from './ui/TouchControls';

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
  const inputManager = new InputManager(eventBus);
  const repairSystem = new RepairSystem(eventBus, stateStore);
  const engine = new Engine(viewportLayer);
  const sceneManager = new SceneManager(engine, eventBus, stateStore);
  const touchControls = new TouchControls(appRoot, inputManager, eventBus, stateStore);
  const hudRoot = new HudRoot(appRoot, eventBus, stateStore);

  sceneManager.register('boot', () => new BootTestScene());
  sceneManager.register(
    'wg-room',
    () => new WgRoomScene(inputManager, eventBus, stateStore),
  );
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
      hudRoot.dispose();
      touchControls.dispose();
      sceneManager.dispose();
      repairSystem.dispose();
      engine.dispose();
      inputManager.dispose();
      eventBus.clear();
      stateStore.clearListeners();
    },
    { once: true },
  );
}

bootstrap();
