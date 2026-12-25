/**
 * Pure, time-clamped camera glide curve shared by the Rack overview and Hardware Inspector.
 * Uses a single cubic ease-out curve with delta clamping so main-thread spikes or tab resumes
 * never cause camera jumps, and yields immediately when the user interacts.
 */

export type GlideVec = readonly [number, number, number];

export const MAX_GLIDE_DT = 0.05;

export type CameraGlide = {
  fromPos: [number, number, number];
  toPos: [number, number, number];
  fromTarget: [number, number, number];
  toTarget: [number, number, number];
  elapsed: number;
  duration: number;
};

export function clamp01(u: number): number {
  if (!Number.isFinite(u) || u <= 0) return 0;
  if (u >= 1) return 1;
  return u;
}

export function cubicEaseOut(u: number): number {
  const t = 1 - clamp01(u);
  return 1 - t * t * t;
}

export function createGlide(
  fromPos: GlideVec,
  toPos: GlideVec,
  fromTarget: GlideVec,
  toTarget: GlideVec,
  durationSec = 0.44,
): CameraGlide {
  return {
    fromPos: [fromPos[0], fromPos[1], fromPos[2]],
    toPos: [toPos[0], toPos[1], toPos[2]],
    fromTarget: [fromTarget[0], fromTarget[1], fromTarget[2]],
    toTarget: [toTarget[0], toTarget[1], toTarget[2]],
    elapsed: 0,
    duration: Math.max(0.05, durationSec),
  };
}

function lerpVec(a: GlideVec, b: GlideVec, k: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function stepGlide(
  glide: CameraGlide,
  rawDt: number,
  reduced: boolean,
): { pos: [number, number, number]; target: [number, number, number]; done: boolean } {
  if (reduced) {
    return {
      pos: [glide.toPos[0], glide.toPos[1], glide.toPos[2]],
      target: [glide.toTarget[0], glide.toTarget[1], glide.toTarget[2]],
      done: true,
    };
  }
  const dt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, MAX_GLIDE_DT) : 0;
  glide.elapsed = Math.min(glide.duration, glide.elapsed + dt);
  const done = glide.elapsed >= glide.duration;
  if (done) {
    return {
      pos: [glide.toPos[0], glide.toPos[1], glide.toPos[2]],
      target: [glide.toTarget[0], glide.toTarget[1], glide.toTarget[2]],
      done: true,
    };
  }
  const k = cubicEaseOut(glide.elapsed / glide.duration);
  return {
    pos: lerpVec(glide.fromPos, glide.toPos, k),
    target: lerpVec(glide.fromTarget, glide.toTarget, k),
    done: false,
  };
}
