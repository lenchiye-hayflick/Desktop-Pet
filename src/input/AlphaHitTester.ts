import * as PIXI from "pixi.js";

type ExtractPlugin = {
  pixels(target?: unknown, frame?: unknown): Uint8Array;
};

type RendererWithExtract = PIXI.Renderer & {
  plugins: {
    extract?: ExtractPlugin;
  };
};

const ALPHA_THRESHOLD = 16;
const SAMPLE_RADIUS = 2;
const REFRESH_INTERVAL_MS = 80;

export class AlphaHitTester {
  private pixels: Uint8Array | null = null;
  private width = 0;
  private height = 0;
  private resolution = 1;
  private lastRefresh = 0;

  constructor(private readonly app: PIXI.Application) {}

  hitTest(x: number, y: number) {
    this.refresh();

    if (!this.pixels) return false;

    const px = Math.round(x * this.resolution);
    const pyFromTop = Math.round(y * this.resolution);

    for (let offsetY = -SAMPLE_RADIUS; offsetY <= SAMPLE_RADIUS; offsetY += 1) {
      for (let offsetX = -SAMPLE_RADIUS; offsetX <= SAMPLE_RADIUS; offsetX += 1) {
        if (this.alphaAt(px + offsetX, pyFromTop + offsetY) > ALPHA_THRESHOLD) {
          return true;
        }
      }
    }

    return false;
  }

  refresh(force = false) {
    const now = performance.now();

    if (!force && now - this.lastRefresh < REFRESH_INTERVAL_MS) {
      return;
    }

    const renderer = this.app.renderer as RendererWithExtract;
    const extract = renderer.plugins.extract;

    if (!extract) return;

    this.app.renderer.render(this.app.stage);

    const pixels = extract.pixels();
    const width = Math.round(renderer.width * renderer.resolution);
    const height = pixels.length / 4 / width;

    if (!Number.isFinite(height) || height <= 0) return;

    this.pixels = pixels;
    this.width = width;
    this.height = Math.round(height);
    this.resolution = renderer.resolution;
    this.lastRefresh = now;
  }

  private alphaAt(px: number, pyFromTop: number) {
    if (!this.pixels) return 0;
    if (px < 0 || px >= this.width || pyFromTop < 0 || pyFromTop >= this.height) {
      return 0;
    }

    const pyFromBottom = this.height - 1 - pyFromTop;
    const index = (pyFromBottom * this.width + px) * 4 + 3;

    return this.pixels[index] ?? 0;
  }
}
