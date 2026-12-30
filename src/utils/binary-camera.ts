export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CameraPose {
  pos: Vec3;
  yaw: number;   // radians around Y axis
  pitch: number; // radians around X axis
  roll: number;  // radians around Z axis
  fov: number;   // focal scale factor relative to max viewport dimension
  shotIndex: number;
  shotName: string;
  shotProgress: number; // 0..1 inside the current shot
  cutFlash: number;     // 0..1 brief optical snap right after a camera cut
}

export interface CameraShot {
  name: string;
  fromPos: Vec3;
  toPos: Vec3;
  fromTarget: Vec3;
  toTarget: Vec3;
  fromRoll: number;
  toRoll: number;
  fromFov: number;
  toFov: number;
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  depth: number;
  scale: number;
  visible: boolean;
}

export const DEFAULT_SHOT_DURATION_MS = 2200;

/**
 * Six distinct cinematic camera angles inside the 3D binary matrix room.
 * Shot 0 matches the iconic reference framing: vast left binary wall sweeping
 * toward a right-side orthogonal corner vanishing point (~64% across the frame).
 */
export const CAMERA_SHOTS: CameraShot[] = [
  {
    name: 'corner-perspective',
    fromPos: { x: 1.5, y: 0.15, z: -2.4 },
    toPos: { x: 0.7, y: -0.05, z: -0.6 },
    fromTarget: { x: -1.4, y: 0.05, z: 6.2 },
    toTarget: { x: -1.9, y: 0.0, z: 6.8 },
    fromRoll: 0.0,
    toRoll: -0.03,
    fromFov: 0.86,
    toFov: 0.9,
  },
  {
    name: 'low-angle-ascent',
    fromPos: { x: -1.8, y: 1.95, z: -2.2 },
    toPos: { x: -0.6, y: 1.2, z: 0.4 },
    fromTarget: { x: 1.6, y: -1.1, z: 6.5 },
    toTarget: { x: 1.1, y: -0.8, z: 7.0 },
    fromRoll: 0.05,
    toRoll: -0.02,
    fromFov: 0.84,
    toFov: 0.9,
  },
  {
    name: 'dutch-diagonal-glide',
    fromPos: { x: 2.2, y: -1.55, z: -1.8 },
    toPos: { x: 0.4, y: -0.35, z: 0.8 },
    fromTarget: { x: -2.0, y: 0.85, z: 6.2 },
    toTarget: { x: -1.2, y: 0.35, z: 7.2 },
    fromRoll: -0.22,
    toRoll: -0.1,
    fromFov: 0.84,
    toFov: 0.9,
  },
  {
    name: 'corridor-push-in',
    fromPos: { x: 0.0, y: 0.0, z: -3.2 },
    toPos: { x: 0.15, y: 0.05, z: 1.6 },
    fromTarget: { x: 0.0, y: 0.0, z: 7.5 },
    toTarget: { x: -0.25, y: 0.08, z: 8.5 },
    fromRoll: 0.0,
    toRoll: 0.04,
    fromFov: 0.88,
    toFov: 0.95,
  },
  {
    name: 'overhead-sweep',
    fromPos: { x: -2.1, y: -2.05, z: -1.9 },
    toPos: { x: 2.0, y: -1.45, z: -0.4 },
    fromTarget: { x: 0.6, y: 1.2, z: 6.2 },
    toTarget: { x: -0.8, y: 0.95, z: 6.8 },
    fromRoll: 0.08,
    toRoll: -0.07,
    fromFov: 0.84,
    toFov: 0.88,
  },
  {
    name: 'right-corner-reverse',
    fromPos: { x: -2.3, y: 0.2, z: -1.4 },
    toPos: { x: -1.2, y: -0.2, z: 0.6 },
    fromTarget: { x: 2.3, y: 0.0, z: 5.8 },
    toTarget: { x: 1.8, y: 0.1, z: 6.6 },
    fromRoll: 0.12,
    toRoll: 0.02,
    fromFov: 0.84,
    toFov: 0.9,
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth sine ease-in-out for natural camera dolly motion within each angle. */
export function easeInOutSine(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return -(Math.cos(Math.PI * clamped) - 1) / 2;
}

/**
 * Computes exact yaw/pitch radians so a camera at `pos` aims straight at `target`.
 * Matches projectPoint3D's rotation convention (Y-yaw then X-pitch, +Z forward, +Y down).
 */
export function computeLookAngles(pos: Vec3, target: Vec3): { yaw: number; pitch: number } {
  const dx = target.x - pos.x;
  const dy = target.y - pos.y;
  const dz = target.z - pos.z;

  // Choose yaw such that dx*cos(-yaw) - dz*sin(-yaw) === 0  =>  tan(yaw) = -dx/dz
  const yaw = -Math.atan2(dx, dz);
  const cosY = Math.cos(-yaw);
  const sinY = Math.sin(-yaw);
  const rz1 = dx * sinY + dz * cosY;

  // Choose pitch such that dy*cos(-pitch) - rz1*sin(-pitch) === 0  =>  tan(pitch) = -dy/rz1
  const pitch = -Math.atan2(dy, Math.max(0.0001, rz1));
  return { yaw, pitch };
}

/**
 * Returns the active shot index and normalized progress (0..1) inside that shot.
 */
export function getShotForTime(
  elapsedMs: number,
  shotDurationMs: number = DEFAULT_SHOT_DURATION_MS
): { shotIndex: number; shotProgress: number } {
  const safeDuration = Math.max(200, shotDurationMs);
  const safeElapsed = Math.max(0, elapsedMs);
  const totalShots = Math.floor(safeElapsed / safeDuration);
  const shotIndex = totalShots % CAMERA_SHOTS.length;
  const shotProgress = (safeElapsed % safeDuration) / safeDuration;
  return { shotIndex, shotProgress };
}

/**
 * Computes the interpolated 3D camera pose for a given elapsed timestamp.
 * Cuts cleanly between distinct camera rigs while gliding continuously inside each shot.
 */
export function getCameraPose(
  elapsedMs: number,
  shotDurationMs: number = DEFAULT_SHOT_DURATION_MS
): CameraPose {
  const { shotIndex, shotProgress } = getShotForTime(elapsedMs, shotDurationMs);
  const shot = CAMERA_SHOTS[shotIndex];
  const eased = easeInOutSine(shotProgress);

  const tSec = Math.max(0, elapsedMs) / 1000;
  const driftX = Math.sin(tSec * 1.1) * 0.06;
  const driftY = Math.cos(tSec * 0.8) * 0.04;
  const driftRoll = Math.sin(tSec * 0.65) * 0.01;

  const pos: Vec3 = {
    x: lerp(shot.fromPos.x, shot.toPos.x, eased) + driftX,
    y: lerp(shot.fromPos.y, shot.toPos.y, eased) + driftY,
    z: lerp(shot.fromPos.z, shot.toPos.z, eased),
  };

  const target: Vec3 = {
    x: lerp(shot.fromTarget.x, shot.toTarget.x, eased),
    y: lerp(shot.fromTarget.y, shot.toTarget.y, eased),
    z: lerp(shot.fromTarget.z, shot.toTarget.z, eased),
  };

  const { yaw, pitch } = computeLookAngles(pos, target);
  const cutFlash = shotProgress < 0.07 ? (1 - shotProgress / 0.07) * 0.35 : 0;

  return {
    pos,
    yaw,
    pitch,
    roll: lerp(shot.fromRoll, shot.toRoll, eased) + driftRoll,
    fov: lerp(shot.fromFov, shot.toFov, eased),
    shotIndex,
    shotName: shot.name,
    shotProgress,
    cutFlash,
  };
}

/**
 * Projects a 3D world coordinate into 2D viewport screen space using the camera pose.
 */
export function projectPoint3D(
  point: Vec3,
  camera: CameraPose,
  width: number,
  height: number,
  nearClip: number = 0.35
): ProjectedPoint {
  const dx = point.x - camera.pos.x;
  const dy = point.y - camera.pos.y;
  const dz = point.z - camera.pos.z;

  const cosY = Math.cos(-camera.yaw);
  const sinY = Math.sin(-camera.yaw);
  const rx = dx * cosY - dz * sinY;
  const rz1 = dx * sinY + dz * cosY;

  const cosP = Math.cos(-camera.pitch);
  const sinP = Math.sin(-camera.pitch);
  const ry1 = dy * cosP - rz1 * sinP;
  const rz2 = dy * sinP + rz1 * cosP;

  const cosR = Math.cos(-camera.roll);
  const sinR = Math.sin(-camera.roll);
  const fx = rx * cosR - ry1 * sinR;
  const fy = rx * sinR + ry1 * cosR;
  const fz = rz2;

  if (fz <= nearClip) {
    return { sx: 0, sy: 0, depth: fz, scale: 0, visible: false };
  }

  const focalLength = Math.max(width, height) * camera.fov;
  const scale = focalLength / fz;
  const sx = width * 0.5 + fx * scale;
  const sy = height * 0.5 + fy * scale;

  return { sx, sy, depth: fz, scale, visible: true };
}

/**
 * Increments a binary counter monotonically and returns its zero-padded binary string.
 */
export function incrementBinaryCounter(value: number, bits: number = 8): string {
  const safeBits = Math.max(1, Math.min(32, Math.floor(bits)));
  const modulus = 2 ** safeBits;
  const normalized = ((Math.floor(value) % modulus) + modulus) % modulus;
  return normalized.toString(2).padStart(safeBits, '0');
}

/**
 * Computes a deterministic pseudo-random value in [0, 1) from an integer seed.
 */
export function seededUnit(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
