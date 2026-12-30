import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA_SHOTS,
  DEFAULT_SHOT_DURATION_MS,
  computeLookAngles,
  getCameraPose,
  getShotForTime,
  incrementBinaryCounter,
  projectPoint3D,
  seededUnit,
} from './binary-camera';

test('incrementBinaryCounter increments monotonically and wraps cleanly at bit boundary', () => {
  assert.equal(incrementBinaryCounter(0, 4), '0000');
  assert.equal(incrementBinaryCounter(1, 4), '0001');
  assert.equal(incrementBinaryCounter(5, 4), '0101');
  assert.equal(incrementBinaryCounter(15, 4), '1111');
  assert.equal(incrementBinaryCounter(16, 4), '0000');
  assert.equal(incrementBinaryCounter(17, 4), '0001');
  assert.equal(incrementBinaryCounter(-1, 4), '1111');
});

test('getShotForTime cycles across all camera shots smoothly', () => {
  const s0 = getShotForTime(0, 2000);
  assert.equal(s0.shotIndex, 0);
  assert.equal(s0.shotProgress, 0);

  const sMid = getShotForTime(1000, 2000);
  assert.equal(sMid.shotIndex, 0);
  assert.equal(sMid.shotProgress, 0.5);

  const s1 = getShotForTime(2000, 2000);
  assert.equal(s1.shotIndex, 1);

  const sWrap = getShotForTime(2000 * CAMERA_SHOTS.length, 2000);
  assert.equal(sWrap.shotIndex, 0);
});

test('getCameraPose produces distinct finite poses across different camera angles', () => {
  const poses = CAMERA_SHOTS.map((_, idx) =>
    getCameraPose(idx * DEFAULT_SHOT_DURATION_MS + 400, DEFAULT_SHOT_DURATION_MS)
  );

  const uniqueNames = new Set(poses.map(p => p.shotName));
  assert.equal(uniqueNames.size, CAMERA_SHOTS.length);

  for (const pose of poses) {
    assert.ok(Number.isFinite(pose.pos.x));
    assert.ok(Number.isFinite(pose.pos.y));
    assert.ok(Number.isFinite(pose.pos.z));
    assert.ok(Number.isFinite(pose.yaw));
    assert.ok(Number.isFinite(pose.pitch));
    assert.ok(Number.isFinite(pose.roll));
    assert.ok(pose.fov > 0);
  }

  // Verify two consecutive shots genuinely differ in camera angle or position
  const deltaPos =
    Math.abs(poses[0].pos.x - poses[1].pos.x) +
    Math.abs(poses[0].pos.y - poses[1].pos.y) +
    Math.abs(poses[0].pos.z - poses[1].pos.z);
  assert.ok(deltaPos > 1.0, 'consecutive shots must move camera significantly');
});

test('projectPoint3D centers aligned points, scales inversely with depth, and culls behind camera', () => {
  const cam = {
    pos: { x: 0, y: 0, z: -5 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    fov: 1.0,
    shotIndex: 0,
    shotName: 'test',
    shotProgress: 0,
    cutFlash: 0,
  };

  const near = projectPoint3D({ x: 0, y: 0, z: -1 }, cam, 1280, 720);
  const far = projectPoint3D({ x: 0, y: 0, z: 5 }, cam, 1280, 720);
  const behind = projectPoint3D({ x: 0, y: 0, z: -8 }, cam, 1280, 720);

  assert.equal(near.visible, true);
  assert.equal(Math.round(near.sx), 640);
  assert.equal(Math.round(near.sy), 360);
  assert.ok(near.scale > far.scale, 'closer point must project larger than farther point');
  assert.equal(behind.visible, false);
});

test('seededUnit is deterministic and bounded to [0, 1)', () => {
  const a = seededUnit(42);
  const b = seededUnit(42);
  const c = seededUnit(43);

  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.ok(a >= 0 && a < 1);
  assert.ok(c >= 0 && c < 1);
});

test('computeLookAngles aims camera straight at arbitrary 3D target', () => {
  const pos = { x: 1.5, y: 0.4, z: -2.0 };
  const target = { x: -2.3, y: -1.2, z: 6.5 };
  const { yaw, pitch } = computeLookAngles(pos, target);

  const cam = {
    pos,
    yaw,
    pitch,
    roll: 0,
    fov: 0.9,
    shotIndex: 0,
    shotName: 'look-test',
    shotProgress: 0,
    cutFlash: 0,
  };

  const projected = projectPoint3D(target, cam, 1440, 900);
  assert.equal(projected.visible, true);
  assert.ok(Math.abs(projected.sx - 720) < 1.0, `expected sx near 720, got ${projected.sx}`);
  assert.ok(Math.abs(projected.sy - 450) < 1.0, `expected sy near 450, got ${projected.sy}`);
});
