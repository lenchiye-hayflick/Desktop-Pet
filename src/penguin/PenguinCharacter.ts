import { Container, Graphics, Point, Ticker } from "pixi.js";
import {
  drawBody,
  drawBodyLower,
  drawBelly,
  drawHead,
  drawFaceMask,
  drawEyeWhite,
  drawEyePupil,
  drawCatchlight1,
  drawCatchlight2,
  drawBlush,
  drawBeak,
  drawWing,
  drawFoot,
  drawTuft,
  BODY_LOWER_CX,
  BODY_LOWER_CY,
  BODY_LOWER_RX,
  BODY_LOWER_RY,
  HEAD_CX,
  HEAD_CY,
  HEAD_R,
} from "./PenguinRenderer";
import { PenguinAnimator } from "./PenguinAnimator";

const MOTION_GROUPS = {
  Idle: {},
  TapHead: {},
  TapBody: {},
  TouchHead: {},
  TouchBody: {},
  FlickHead: {},
  FlickBody: {},
};

export class PenguinCharacter extends Container {
  readonly internalModel = {
    settings: {
      motions: MOTION_GROUPS,
    },
  };

  readonly anchor = {
    set: (x: number, y?: number) => {
      const bounds = this.getLocalBounds();
      this.pivot.set(bounds.x + bounds.width * x, bounds.y + bounds.height * (y ?? x));
    },
  };

  private animator: PenguinAnimator;
  private bodyUpper: Graphics;
  private bodyLower: Graphics;
  private head: Graphics;

  constructor(ticker: Ticker) {
    super();

    // Create all body parts
    this.bodyUpper = new Graphics();
    this.bodyLower = new Graphics();
    const belly = new Graphics();
    this.head = new Graphics();
    const faceMask = new Graphics();
    const leftBlush = new Graphics();
    const rightBlush = new Graphics();
    const leftEyeWhite = new Graphics();
    const leftEyePupil = new Graphics();
    const leftCatch1 = new Graphics();
    const leftCatch2 = new Graphics();
    const rightEyeWhite = new Graphics();
    const rightEyePupil = new Graphics();
    const rightCatch1 = new Graphics();
    const rightCatch2 = new Graphics();
    const beak = new Graphics();
    const leftWing = new Graphics();
    const rightWing = new Graphics();
    const leftFoot = new Graphics();
    const rightFoot = new Graphics();
    const tuft = new Graphics();

    // Draw all parts
    drawBody(this.bodyUpper);
    drawBodyLower(this.bodyLower);
    drawBelly(belly);
    drawHead(this.head);
    drawFaceMask(faceMask);
    drawBlush(leftBlush, "left");
    drawBlush(rightBlush, "right");
    drawEyeWhite(leftEyeWhite, "left");
    drawEyePupil(leftEyePupil, "left");
    drawCatchlight1(leftCatch1, "left");
    drawCatchlight2(leftCatch2, "left");
    drawEyeWhite(rightEyeWhite, "right");
    drawEyePupil(rightEyePupil, "right");
    drawCatchlight1(rightCatch1, "right");
    drawCatchlight2(rightCatch2, "right");
    drawBeak(beak);
    drawWing(leftWing, "left");
    drawWing(rightWing, "right");
    drawFoot(leftFoot, "left");
    drawFoot(rightFoot, "right");
    drawTuft(tuft);

    // Add children in back-to-front order
    this.addChild(
      leftFoot,        // 0: back
      rightFoot,       // 1
      leftWing,        // 2
      this.bodyUpper,  // 3
      this.bodyLower,  // 4
      belly,           // 5: white tummy
      rightWing,       // 6
      this.head,       // 7
      faceMask,        // 8
      leftBlush,       // 9
      rightBlush,      // 10
      leftEyeWhite,    // 11
      rightEyeWhite,   // 12
      leftEyePupil,    // 13
      rightEyePupil,   // 14
      leftCatch1,      // 15
      leftCatch2,      // 16
      rightCatch1,     // 17
      rightCatch2,     // 18
      beak,            // 19
      tuft,            // 20: front
    );

    this.animator = new PenguinAnimator(ticker, {
      body: this.bodyLower,
      head: this.head,
      belly,
      leftEyeWhite,
      leftEyePupil,
      rightEyeWhite,
      rightEyePupil,
      leftWing,
      rightWing,
    });

    // Z-ordering
    this.sortableChildren = true;
    leftFoot.zIndex = 0;
    rightFoot.zIndex = 0;
    leftWing.zIndex = 1;
    this.bodyUpper.zIndex = 2;
    this.bodyLower.zIndex = 2;
    belly.zIndex = 3;
    rightWing.zIndex = 4;
    this.head.zIndex = 5;
    faceMask.zIndex = 6;
    leftBlush.zIndex = 7;
    rightBlush.zIndex = 7;
    leftEyeWhite.zIndex = 8;
    rightEyeWhite.zIndex = 8;
    leftEyePupil.zIndex = 9;
    rightEyePupil.zIndex = 9;
    leftCatch1.zIndex = 10;
    leftCatch2.zIndex = 10;
    rightCatch1.zIndex = 10;
    rightCatch2.zIndex = 10;
    beak.zIndex = 11;
    tuft.zIndex = 12;
  }

  static async from(ticker: Ticker): Promise<PenguinCharacter> {
    const character = new PenguinCharacter(ticker);
    character.getBounds();
    return character;
  }

  hitTest(x: number, y: number): string[] {
    const local = this.toLocal(new Point(x, y), undefined);
    const areas: string[] = [];

    // Head: circle at (0, -272) with radius 60
    const headDx = local.x - HEAD_CX;
    const headDy = local.y - HEAD_CY;
    if (Math.sqrt(headDx * headDx + headDy * headDy) <= HEAD_R) {
      areas.push("Head");
    }

    // Body: check lower body ellipse (wider) at (0, -125) rx=75 ry=88
    if (areas.length === 0) {
      const bx = local.x - BODY_LOWER_CX;
      const by = local.y - BODY_LOWER_CY;
      const t = (bx * bx) / (BODY_LOWER_RX * BODY_LOWER_RX) + (by * by) / (BODY_LOWER_RY * BODY_LOWER_RY);
      if (t <= 1.0) {
        areas.push("Body");
      }
    }

    return areas;
  }

  motion(group: string): Promise<void> {
    return this.animator.play(group);
  }

  focus(x: number, y: number) {
    const local = this.toLocal(new Point(x, y), undefined);
    this.animator.setLookTarget(local.x, local.y);
  }

  destroy(options?: Parameters<Container["destroy"]>[0]) {
    this.animator.destroy();
    super.destroy(options);
  }
}
