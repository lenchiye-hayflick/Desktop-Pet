import { Graphics } from "pixi.js";

// --- Cute penguin proportions (chibi style: big head, round body) ---

// Body: pear shape made from two overlapping ellipses
const BODY_UPPER_CX = 0;
const BODY_UPPER_CY = -200;
const BODY_UPPER_RX = 55;
const BODY_UPPER_RY = 60;

const BODY_LOWER_CX = 0;
const BODY_LOWER_CY = -125;
const BODY_LOWER_RX = 75;
const BODY_LOWER_RY = 88;

// Head: big round circle
const HEAD_CX = 0;
const HEAD_CY = -272;
const HEAD_R = 60;

// Belly: white oval on lower body
const BELLY_CX = 0;
const BELLY_CY = -138;
const BELLY_RX = 52;
const BELLY_RY = 72;

// Face mask: lighter area on head
const FACE_CX = 0;
const FACE_CY = -266;
const FACE_RX = 42;
const FACE_RY = 38;

// Eyes: big and sparkly
const EYE_OFFSET_X = 23;
const EYE_Y = -280;
const EYE_WHITE_R = 13;
const EYE_PUPIL_R = 6;
const CATCHLIGHT_1_OFFSET = 5; // top-left highlight
const CATCHLIGHT_1_R = 3.5;
const CATCHLIGHT_2_OFFSET_X = 4; // small bottom-right highlight
const CATCHLIGHT_2_OFFSET_Y = 5;
const CATCHLIGHT_2_R = 1.8;

// Blush: pink cheeks
const BLUSH_OFFSET_X = 37;
const BLUSH_Y = -256;
const BLUSH_RX = 11;
const BLUSH_RY = 7;

// Beak: tiny cute triangle
const BEAK_Y = -248;

// Wings: small stubby flippers
const WING_OFFSET_X = 72;
const WING_Y = -165;
const WING_RX = 15;
const WING_RY = 42;

// Feet: round flat ovals
const FOOT_OFFSET_X = 22;
const FOOT_Y = -5;
const FOOT_RX = 22;
const FOOT_RY = 10;

// Hair tuft on top of head
const TUFT_Y = -332;

// --- Soft warm colors ---
const COLOR_BODY = 0x2d3f52;
const COLOR_BELLY = 0xfdfdfe;
const COLOR_HEAD = 0x2d3f52;
const COLOR_FACE = 0xeef2f6;
const COLOR_BEAK = 0xff9a5c;
const COLOR_FEET = 0xff9a5c;
const COLOR_BLUSH = 0xffb8b8;
const COLOR_EYE_WHITE = 0xffffff;
const COLOR_EYE_PUPIL = 0x1c1c2e;

function ellipse(g: Graphics, cx: number, cy: number, rx: number, ry: number) {
  if (rx <= 0 || ry <= 0) return;
  const n = 32;
  const points: number[] = [];
  for (let i = 0; i < n; i++) {
    const angle = (Math.PI * 2 * i) / n;
    points.push(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry);
  }
  g.drawPolygon(points);
}

function roundedTriangle(g: Graphics, x: number, y: number, w: number, h: number) {
  g.moveTo(x, y + h);
  g.lineTo(x - w / 2, y);
  g.lineTo(x + w / 2, y);
  g.closePath();
}

// --- Drawing functions ---

export function drawBody(g: Graphics) {
  g.clear();
  g.beginFill(COLOR_BODY);
  ellipse(g, BODY_UPPER_CX, BODY_UPPER_CY, BODY_UPPER_RX, BODY_UPPER_RY);
  g.endFill();
}

export function drawBodyLower(g: Graphics) {
  g.clear();
  g.beginFill(COLOR_BODY);
  ellipse(g, BODY_LOWER_CX, BODY_LOWER_CY, BODY_LOWER_RX, BODY_LOWER_RY);
  g.endFill();
}

export function drawBelly(g: Graphics) {
  g.clear();
  g.beginFill(COLOR_BELLY);
  ellipse(g, BELLY_CX, BELLY_CY, BELLY_RX, BELLY_RY);
  g.endFill();
}

export function drawHead(g: Graphics) {
  g.clear();
  g.beginFill(COLOR_HEAD);
  g.drawCircle(HEAD_CX, HEAD_CY, HEAD_R);
  g.endFill();
}

export function drawFaceMask(g: Graphics) {
  g.clear();
  g.beginFill(COLOR_FACE);
  ellipse(g, FACE_CX, FACE_CY, FACE_RX, FACE_RY);
  g.endFill();
}

export function drawEyeWhite(g: Graphics, side: "left" | "right") {
  const x = side === "left" ? HEAD_CX - EYE_OFFSET_X : HEAD_CX + EYE_OFFSET_X;
  g.clear();
  g.beginFill(COLOR_EYE_WHITE);
  g.drawCircle(x, EYE_Y, EYE_WHITE_R);
  g.endFill();
}

export function drawEyePupil(g: Graphics, side: "left" | "right") {
  const x = side === "left" ? HEAD_CX - EYE_OFFSET_X : HEAD_CX + EYE_OFFSET_X;
  g.clear();
  g.beginFill(COLOR_EYE_PUPIL);
  g.drawCircle(x, EYE_Y + 1, EYE_PUPIL_R);
  g.endFill();
}

export function drawCatchlight1(g: Graphics, side: "left" | "right") {
  const x = side === "left"
    ? HEAD_CX - EYE_OFFSET_X - CATCHLIGHT_1_OFFSET
    : HEAD_CX + EYE_OFFSET_X - CATCHLIGHT_1_OFFSET;
  g.clear();
  g.beginFill(COLOR_EYE_WHITE);
  g.drawCircle(x, EYE_Y - CATCHLIGHT_1_OFFSET, CATCHLIGHT_1_R);
  g.endFill();
}

export function drawCatchlight2(g: Graphics, side: "left" | "right") {
  const x = side === "left"
    ? HEAD_CX - EYE_OFFSET_X + CATCHLIGHT_2_OFFSET_X
    : HEAD_CX + EYE_OFFSET_X + CATCHLIGHT_2_OFFSET_X;
  g.clear();
  g.beginFill(COLOR_EYE_WHITE);
  g.drawCircle(x, EYE_Y + CATCHLIGHT_2_OFFSET_Y, CATCHLIGHT_2_R);
  g.endFill();
}

export function drawBlush(g: Graphics, side: "left" | "right") {
  const x = side === "left" ? HEAD_CX - BLUSH_OFFSET_X : HEAD_CX + BLUSH_OFFSET_X;
  g.clear();
  g.beginFill(COLOR_BLUSH, 0.55);
  ellipse(g, x, BLUSH_Y, BLUSH_RX, BLUSH_RY);
  g.endFill();
}

export function drawBeak(g: Graphics) {
  g.clear();
  g.beginFill(COLOR_BEAK);
  roundedTriangle(g, HEAD_CX, BEAK_Y, 14, 9);
  g.endFill();
}

export function drawWing(g: Graphics, side: "left" | "right") {
  const cx = side === "left" ? BODY_LOWER_CX - WING_OFFSET_X : BODY_LOWER_CX + WING_OFFSET_X;
  g.clear();
  g.beginFill(COLOR_BODY);
  ellipse(g, cx, WING_Y, WING_RX, WING_RY);
  g.endFill();
}

export function drawFoot(g: Graphics, side: "left" | "right") {
  const cx = side === "left" ? -FOOT_OFFSET_X : FOOT_OFFSET_X;
  g.clear();
  g.beginFill(COLOR_FEET);
  ellipse(g, cx, FOOT_Y, FOOT_RX, FOOT_RY);
  g.endFill();
}

export function drawTuft(g: Graphics) {
  g.clear();
  g.beginFill(COLOR_HEAD);
  // Two small bumps on top of head
  g.drawCircle(HEAD_CX - 7, TUFT_Y, 8);
  g.drawCircle(HEAD_CX + 7, TUFT_Y + 2, 7);
  g.endFill();
}

// Export constants for hit testing
export {
  BODY_LOWER_CX, BODY_LOWER_CY, BODY_LOWER_RX, BODY_LOWER_RY,
  HEAD_CX, HEAD_CY, HEAD_R,
};
