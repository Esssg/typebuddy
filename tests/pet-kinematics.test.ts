import assert from 'node:assert/strict';
import test from 'node:test';
import { ARM_LIMITS, solveArm, transformedJoints } from '../src/core/kinematics';
import type { Point } from '../src/shared/types';

const shoulder: Point = [400, 615], elbow: Point = [344.35, 646.48], wrist: Point = [303.97, 659.52];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('neutral cursor reproduces the supplied rig without moving its joints', () => {
  const angles = solveArm(shoulder, elbow, wrist, wrist);
  assert.ok(Math.abs(angles.shoulder) < 1e-10);
  assert.ok(Math.abs(angles.elbow) < 1e-10);
  const joints = transformedJoints(shoulder, elbow, wrist, angles);
  assert.ok(distance(joints.wrist, wrist) < 1e-8);
});

test('tracking preserves both bone lengths and connected parent-child joints', () => {
  for (const target of [[280, 645], [320, 673], [305, 650]] as Point[]) {
    const angles = solveArm(shoulder, elbow, wrist, target);
    const joints = transformedJoints(shoulder, elbow, wrist, angles);
    assert.ok(Math.abs(distance(shoulder, joints.elbow) - distance(shoulder, elbow)) < 1e-8);
    assert.ok(Math.abs(distance(joints.elbow, joints.wrist) - distance(elbow, wrist)) < 1e-8);
    assert.ok(Math.abs(angles.shoulder) <= ARM_LIMITS.shoulder);
    assert.ok(Math.abs(angles.elbow) <= ARM_LIMITS.elbow);
    assert.ok(Math.abs(angles.wrist) <= ARM_LIMITS.wrist);
  }
});

test('unreachable cursor positions and a degenerate custom rig stay finite', () => {
  const far = solveArm(shoulder, elbow, wrist, [100000, -100000]);
  assert.ok(Object.values(far).every(Number.isFinite));
  assert.deepEqual(solveArm(shoulder, shoulder, wrist, wrist), { shoulder: 0, elbow: 0, wrist: 0 });
});
