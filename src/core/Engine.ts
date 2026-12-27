import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  SRGBColorSpace,
  WebGLRenderer,
  type Camera,
  type Scene,
} from 'three';
import { ENGINE_LIMITS } from '../data/constants';

export interface RenderStats {
  readonly drawCalls: number;
  readonly triangles: number;
}

/**
 * Owns the single WebGLRenderer for the entire application lifecycle.
 */
export class Engine {
  public readonly renderer: WebGLRenderer;
  private readonly container: HTMLElement;
  private readonly resizeObserver: ResizeObserver;
  private readonly onContextLostBound: (event: Event) => void;
  private readonly onContextRestoredBound: () => void;
  private onResizeCallback: ((width: number, height: number) => void) | null = null;
  private width = 1;
  private height = 1;
  private contextLost = false;

  public constructor(container: HTMLElement) {
    this.container = container;

    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });

    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.domElement.className = 'game-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Mein Weg 3D Viewport');

    this.container.appendChild(this.renderer.domElement);

    this.onContextLostBound = (event: Event): void => {
      event.preventDefault();
      this.contextLost = true;
      console.warn('WebGL context lost');
    };

    this.onContextRestoredBound = (): void => {
      this.contextLost = false;
      this.applySize();
      console.warn('WebGL context restored');
    };

    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.onContextLostBound,
      false,
    );
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.onContextRestoredBound,
      false,
    );

    this.resizeObserver = new ResizeObserver(() => {
      this.applySize();
    });
    this.resizeObserver.observe(this.container);

    this.applySize();
  }

  public setResizeHandler(handler: (width: number, height: number) => void): void {
    this.onResizeCallback = handler;
    handler(this.width, this.height);
  }

  public getSize(): { readonly width: number; readonly height: number } {
    return { width: this.width, height: this.height };
  }

  public getPixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, ENGINE_LIMITS.maxPixelRatio);
  }

  public applySize(): void {
    const nextWidth = Math.max(1, Math.floor(this.container.clientWidth));
    const nextHeight = Math.max(1, Math.floor(this.container.clientHeight));
    this.width = nextWidth;
    this.height = nextHeight;

    this.renderer.setPixelRatio(this.getPixelRatio());
    this.renderer.setSize(nextWidth, nextHeight, false);

    if (this.onResizeCallback) {
      this.onResizeCallback(nextWidth, nextHeight);
    }
  }

  public render(scene: Scene, camera: Camera): void {
    if (this.contextLost) {
      return;
    }

    this.renderer.render(scene, camera);
  }

  public getRenderStats(): RenderStats {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener(
      'webglcontextlost',
      this.onContextLostBound,
    );
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.onContextRestoredBound,
    );
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
