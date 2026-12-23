import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { attachArm, attachmentPoint, placeArmSegment, type ArmSegment } from '../src/core/arm-attachment';
import { solveArm, transformedJoints } from '../src/core/kinematics';
import type { ArmSide, Point, SkinRig } from '../src/shared/types';

const near = (actual: Point, expected: Point) => assert(Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < 1e-8, `${actual} must equal ${expected}`);
const characters = ['parts_image', 'characters/usagi', 'characters/hachiware', 'characters/momonga', 'characters/rakko'];
const segmentPoint = ([x, y]: Point, { matrix: [a, b, c, d, e, f] }: ArmSegment): Point => [a * x + c * y + e, b * x + d * y + f];

test('all five characters attach both arms at the body sides above the keyboard', () => {
  for (const character of characters) {
    const rig = JSON.parse(readFileSync(`${character}/rig.json`, 'utf8')) as SkinRig;
    assert(rig.arm_attachment);
    for (const side of ['left', 'right'] as ArmSide[]) {
      const shoulder = rig.pivots[`shoulder_${side}`];
      const source = rig.arm_attachment.source_shoulders[side];
      assert(shoulder[1] <= 570);
      assert(shoulder[1] < source[1] - 40);
      assert(side === 'left' ? shoulder[0] < 460 : shoulder[0] > 560);
      near(attachmentPoint(source, attachArm(source, shoulder, rig.arm_attachment.idle_contacts[side])), shoulder);
    }
  }
});

test('every keyboard pose moves its root and preserves the hand, contact and key polygon', () => {
  let poses = 0;
  for (const character of characters) {
    const rig = JSON.parse(readFileSync(`${character}/rig.json`, 'utf8')) as SkinRig;
    for (const pose of Object.values(rig.keys)) {
      const source = rig.arm_attachment!.source_shoulders[pose.arm];
      const shoulder = rig.pivots[`shoulder_${pose.arm}`];
      const attachment = attachArm(source, shoulder, pose.contact!);
      assert(attachment);
      near(attachmentPoint(source, attachment), shoulder);
      near(attachmentPoint(pose.contact!, attachment), pose.contact!);
      for (const point of pose.key_polygon ?? []) near(attachmentPoint(point, attachment), point);
      const [a, b, c, d] = attachment.matrix;
      assert(a * d - b * c > 0, 'arm artwork must never fold over');
      // The seam joins continuously and stretching retains the arm's width.
      const { boundary, normal: [nx, ny] } = attachment;
      for (const offset of [-12, 0, 12]) {
        const point: Point = [boundary[0] - ny * offset, boundary[1] + nx * offset];
        near(attachmentPoint(point, attachment), point);
      }
      poses++;
    }
  }
  assert.equal(poses, 130);
});

test('mouse upper arms reach the new shoulder while elbows, wrists and mouse remain connected', () => {
  for (const character of characters) {
    const rig = JSON.parse(readFileSync(`${character}/rig.json`, 'utf8')) as SkinRig;
    const source = rig.arm_attachment!.source_shoulders[rig.mouse_arm_side];
    const shoulder = rig.pivots[`shoulder_${rig.mouse_arm_side}`];
    const elbow = rig.pivots.mouse_elbow, wrist = rig.pivots.mouse_wrist;
    const sourceJoints = rig.arm_attachment!.source_mouse_joints!;
    const upper = placeArmSegment(source, sourceJoints.elbow, shoulder, elbow, true)!;
    const lower = placeArmSegment(sourceJoints.elbow, sourceJoints.wrist, elbow, wrist)!;
    near(segmentPoint(source, upper), shoulder);
    near(segmentPoint(sourceJoints.elbow, upper), elbow);
    near(segmentPoint(sourceJoints.elbow, lower), elbow);
    near(segmentPoint(sourceJoints.wrist, lower), wrist);
    near(transformedJoints(shoulder, elbow, wrist, solveArm(shoulder, elbow, wrist, wrist)).wrist, wrist);
    for (const target of [[wrist[0] - 30, wrist[1] - 20], [wrist[0] + 30, wrist[1] + 20]] as Point[]) {
      const angles = solveArm(shoulder, elbow, wrist, target);
      const moved = transformedJoints(shoulder, elbow, wrist, angles);
      assert(Math.abs(Math.hypot(moved.elbow[0] - shoulder[0], moved.elbow[1] - shoulder[1]) - Math.hypot(elbow[0] - shoulder[0], elbow[1] - shoulder[1])) < 1e-8);
    }
  }
});

test('mouse forearms continue toward the paw instead of doubling back at the wrist', () => {
  for (const character of characters) {
    const rig = JSON.parse(readFileSync(`${character}/rig.json`, 'utf8')) as SkinRig;
    const shoulder = rig.pivots.shoulder_left, elbow = rig.pivots.mouse_elbow, wrist = rig.pivots.mouse_wrist;
    const source = rig.arm_attachment!.source_mouse_joints!;
    assert(elbow[0] < shoulder[0]);
    assert(wrist[0] < elbow[0], 'the wrist must continue from the outside elbow toward the mouse');
    near(wrist, source.wrist);
    const lower: Point = [wrist[0] - elbow[0], wrist[1] - elbow[1]];
    const stub: Point = [source.wrist[0] - source.elbow[0], source.wrist[1] - source.elbow[1]];
    const restBend = (elbow[0] - shoulder[0]) * lower[1] - (elbow[1] - shoulder[1]) * lower[0];
    const alignment = (a: Point, b: Point) => (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b));
    assert(alignment(lower, stub) > Math.cos(Math.PI / 6), 'neutral forearm must align with the supplied wrist within 30 degrees');
    for (const offset of [[0, 0], [-36, -26], [-36, 26], [36, -26], [36, 26]] as Point[]) {
      const angles = solveArm(shoulder, elbow, wrist, [wrist[0] + offset[0], wrist[1] + offset[1]]);
      const moved = transformedJoints(shoulder, elbow, wrist, angles);
      const upper: Point = [moved.elbow[0] - shoulder[0], moved.elbow[1] - shoulder[1]];
      const lower: Point = [moved.wrist[0] - moved.elbow[0], moved.wrist[1] - moved.elbow[1]];
      assert((upper[0] * lower[1] - upper[1] * lower[0]) * restBend > 0, 'pointer tracking must preserve the natural elbow bend');
      const angle = angles.shoulder + angles.elbow + angles.wrist;
      const movedStub: Point = [stub[0] * Math.cos(angle) - stub[1] * Math.sin(angle), stub[0] * Math.sin(angle) + stub[1] * Math.cos(angle)];
      assert(alignment(lower, movedStub) > Math.cos(Math.PI / 4), 'tracking must keep wrist flexion under 45 degrees');
    }
  }
});

test('turning a mouse forearm preserves its width and never folds or mirrors the artwork', () => {
  const sourceStart: Point = [344.35, 646.48], sourceEnd: Point = [303.97, 659.52];
  const start: Point = [327, 639];
  const segment = placeArmSegment(sourceStart, sourceEnd, start, sourceEnd)!;
  const [a, b, c, d] = segment.matrix;
  assert(a * d - b * c > 0);
  const length = Math.hypot(sourceStart[0] - sourceEnd[0], sourceStart[1] - sourceEnd[1]);
  const perpendicular: Point = [-(sourceStart[1] - sourceEnd[1]) / length, (sourceStart[0] - sourceEnd[0]) / length];
  const p = segmentPoint(sourceEnd, segment);
  const q = segmentPoint([sourceEnd[0] + 10 * perpendicular[0], sourceEnd[1] + 10 * perpendicular[1]], segment);
  assert(Math.abs(Math.hypot(q[0] - p[0], q[1] - p[1]) - 10) < 1e-8);
  assert.equal(placeArmSegment(sourceStart, sourceStart, start, sourceEnd), null);
});

test('unchanged and zero-length arm artwork needs no deformation', () => {
  assert.equal(attachArm([4, 6], [4, 6], [8, 9]), null);
  assert.equal(attachArm([4, 6], [3, 2], [4, 6]), null);
  near(attachmentPoint([3, 8], null), [3, 8]);
});
