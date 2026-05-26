import { Graphics, Ticker } from "pixi.js";

type EyeParts = {
  white: Graphics;
  pupil: Graphics;
  basePupilX: number;
  basePupilY: number;
};

type WingParts = {
  graphic: Graphics;
  side: "left" | "right";
};

export class PenguinAnimator {
  private ticker: Ticker;
  private body: Graphics;
  private head: Graphics;
  private belly: Graphics;
  private eyes: [EyeParts, EyeParts];
  private wings: [WingParts, WingParts];

  private idleFn: ((dt: number) => void) | null = null;
  private reactionFn: ((dt: number) => boolean) | null = null;

  private blinkCooldown = 0;
  private eyesClosed = false;
  private blinkProgress = 0;

  private lookTarget: { x: number; y: number } | null = null;

  private idleTime = 0;
  private bodyBaseY: number;
  private headBaseY: number;
  private bellyBaseY: number;

  constructor(
    ticker: Ticker,
    parts: {
      body: Graphics;
      head: Graphics;
      belly: Graphics;
      leftEyeWhite: Graphics;
      leftEyePupil: Graphics;
      rightEyeWhite: Graphics;
      rightEyePupil: Graphics;
      leftWing: Graphics;
      rightWing: Graphics;
    },
  ) {
    this.ticker = ticker;
    this.body = parts.body;
    this.head = parts.head;
    this.belly = parts.belly;

    this.bodyBaseY = parts.body.y;
    this.headBaseY = parts.head.y;
    this.bellyBaseY = parts.belly.y;

    this.eyes = [
      {
        white: parts.leftEyeWhite,
        pupil: parts.leftEyePupil,
        basePupilX: parts.leftEyePupil.x,
        basePupilY: parts.leftEyePupil.y,
      },
      {
        white: parts.rightEyeWhite,
        pupil: parts.rightEyePupil,
        basePupilX: parts.rightEyePupil.x,
        basePupilY: parts.rightEyePupil.y,
      },
    ];

    this.wings = [
      { graphic: parts.leftWing, side: "left" },
      { graphic: parts.rightWing, side: "right" },
    ];

    this.startIdle();
  }

  startIdle() {
    this.stopIdle();
    this.idleTime = 0;

    const fn = () => {
      const ms = this.ticker.elapsedMS;
      this.idleTime += ms;

      // Gentle bobbing
      const bob = Math.sin(this.idleTime * 0.003) * 3;
      const bodyY = this.bodyBaseY + bob;
      this.body.y = bodyY;
      this.head.y = this.headBaseY + bob;
      this.belly.y = this.bellyBaseY + bob;
      this.bodyBaseY = this.bodyBaseY; // keep reference stable

      // Wings gentle sway
      const sway = Math.sin(this.idleTime * 0.002) * 0.06;
      for (const wing of this.wings) {
        wing.graphic.rotation = sway * (wing.side === "left" ? 1 : -1);
        wing.graphic.scale.y = 1 + Math.abs(sway) * 0.5;
      }

      // Blinking
      this.blinkCooldown -= ms;
      if (this.blinkCooldown <= 0 && !this.eyesClosed) {
        this.eyesClosed = true;
        this.blinkProgress = 0;
      }
      if (this.eyesClosed) {
        this.blinkProgress += ms / 150;
        const t = Math.min(1, this.blinkProgress);
        const blinkScaleY = 1 - t * 0.9;
        for (const eye of this.eyes) {
          eye.white.scale.y = blinkScaleY;
        }
        if (t >= 1) {
          this.eyesClosed = false;
          this.blinkCooldown = 2000 + Math.random() * 3000;
          for (const eye of this.eyes) {
            eye.white.scale.y = 1;
          }
        }
      }

      // Eye look tracking
      for (const eye of this.eyes) {
        const tx = this.lookTarget ? Math.max(-3, Math.min(3, (this.lookTarget.x - eye.basePupilX) * 0.02)) : 0;
        const ty = this.lookTarget ? Math.max(-2, Math.min(2, (this.lookTarget.y - eye.basePupilY) * 0.02)) : 0;
        eye.pupil.x = eye.basePupilX + (tx - (eye.pupil.x - eye.basePupilX)) * 0.1;
        eye.pupil.y = eye.basePupilY + (ty - (eye.pupil.y - eye.basePupilY)) * 0.1;
      }
    };

    this.ticker.add(fn);
    this.idleFn = fn;
  }

  stopIdle() {
    if (this.idleFn) {
      this.ticker.remove(this.idleFn);
      this.idleFn = null;
    }
  }

  play(group: string): Promise<void> {
    return new Promise((resolve) => {
      this.stopIdle();

      const duration = getMotionDuration(group);
      let elapsed = 0;

      const fn = () => {
        const ms = this.ticker.elapsedMS;
        elapsed += ms;
        const t = Math.min(1, elapsed / duration);
        const done = t >= 1;

        switch (group.toLowerCase()) {
          case "taphead":
          case "touchhead": {
            const s = group.toLowerCase() === "taphead" ? easeOutElastic(t) : easeInOutQuad(t);
            const squish = 1 - (1 - s) * 0.15;
            this.head.scale.set(squish, 2 - squish);
            break;
          }
          case "flickhead": {
            const s = easeShake(t);
            this.head.x = s * 12;
            break;
          }
          case "tapbody":
          case "touchbody": {
            const s = group.toLowerCase() === "tapbody" ? easeOutElastic(t) : easeInOutQuad(t);
            const squish = 1 - (1 - s) * 0.1;
            this.body.scale.set(squish, 2 - squish);
            this.belly.scale.set(squish, 2 - squish);
            // Wing flap
            const flap = Math.sin(t * Math.PI * 2) * 0.3 * (1 - t);
            for (const wing of this.wings) {
              wing.graphic.rotation = flap * (wing.side === "left" ? -1 : 1);
            }
            break;
          }
          case "flickbody": {
            const s = easeShake(t);
            this.body.x = s * 8;
            this.head.x = s * 10;
            this.belly.x = s * 6;
            break;
          }
          default:
            break;
        }

        if (done) {
          this.resetTransforms();
          resolve();
          this.startIdle();
        }
      };

      this.reactionFn = () => {
        fn();
        return elapsed >= duration;
      };

      this.ticker.add(this.reactionFn);
    });
  }

  setLookTarget(x: number, y: number) {
    this.lookTarget = { x, y };
  }

  destroy() {
    this.stopIdle();
    if (this.reactionFn) {
      this.ticker.remove(this.reactionFn);
      this.reactionFn = null;
    }
  }

  private resetTransforms() {
    this.body.scale.set(1);
    this.body.x = 0;
    this.head.scale.set(1);
    this.head.x = 0;
    this.belly.scale.set(1);
    this.belly.x = 0;
    for (const wing of this.wings) {
      wing.graphic.rotation = 0;
      wing.graphic.scale.y = 1;
    }
  }
}

function getMotionDuration(group: string): number {
  switch (group.toLowerCase()) {
    case "taphead":
      return 600;
    case "touchhead":
      return 450;
    case "flickhead":
      return 350;
    case "tapbody":
      return 600;
    case "touchbody":
      return 450;
    case "flickbody":
      return 400;
    default:
      return 500;
  }
}

function easeOutElastic(t: number): number {
  if (t === 0 || t === 1) return t;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function easeShake(t: number): number {
  return Math.sin(t * Math.PI * 4) * (1 - t) * (1 - t);
}
