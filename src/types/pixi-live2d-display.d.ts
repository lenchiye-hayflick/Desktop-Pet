declare module "pixi-live2d-display/cubism4" {
  import { Container } from "pixi.js";

  export class Live2DModel extends Container {
    static from(source: string, options?: Record<string, unknown>): Promise<Live2DModel>;

    anchor: {
      set(x: number, y?: number): void;
    };

    internalModel?: {
      settings?: {
        motions?: Record<string, unknown>;
      };
    };

    focus(x: number, y: number, instant?: boolean): void;
    hitTest(x: number, y: number): string[];
    motion(group: string, index?: number, priority?: number): Promise<unknown>;
    expression(name?: string | number): Promise<unknown>;
  }
}
