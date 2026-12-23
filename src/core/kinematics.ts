import type { Point } from '../shared/types';
import { clamp } from './input';

export interface ArmAngles { shoulder: number; elbow: number; wrist: number }
export const ARM_LIMITS = { shoulder: Math.PI / 15, elbow: Math.PI / 12, wrist: Math.PI / 15 };

function angleDifference(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

export function rotatePoint(point: Point, pivot: Point, angle: number): Point {
  const x = point[0] - pivot[0], y = point[1] - pivot[1];
  return [pivot[0] + x * Math.cos(angle) - y * Math.sin(angle), pivot[1] + x * Math.sin(angle) + y * Math.cos(angle)];
}

/** Two-bone IK keeps the artwork's lengths and original elbow bend. */
export function solveArm(shoulder: Point, elbow: Point, wrist: Point, target: Point): ArmAngles {
  const first: Point = [elbow[0] - shoulder[0], elbow[1] - shoulder[1]];
  const second: Point = [wrist[0] - elbow[0], wrist[1] - elbow[1]];
  const l1 = Math.hypot(...first), l2 = Math.hypot(...second);
  if (l1 < 0.01 || l2 < 0.01) return { shoulder: 0, elbow: 0, wrist: 0 };
  const restShoulder = Math.atan2(first[1], first[0]);
  const restElbow = angleDifference(Math.atan2(second[1], second[0]), restShoulder);
  const x = target[0] - shoulder[0], y = target[1] - shoulder[1];
  const distance = clamp(Math.hypot(x, y), Math.abs(l1 - l2) + 0.001, l1 + l2 - 0.001);
  const bend = restElbow < 0 ? -1 : 1;
  const relative = bend * Math.acos(clamp((distance * distance - l1 * l1 - l2 * l2) / (2 * l1 * l2), -1, 1));
  const shoulderAngle = Math.atan2(y, x) - Math.atan2(l2 * Math.sin(relative), l1 + l2 * Math.cos(relative));
  const shoulderDelta = clamp(angleDifference(shoulderAngle, restShoulder), -ARM_LIMITS.shoulder, ARM_LIMITS.shoulder);
  const elbowDelta = clamp(angleDifference(relative, restElbow), -ARM_LIMITS.elbow, ARM_LIMITS.elbow);
  return {
    shoulder: shoulderDelta,
    elbow: elbowDelta,
    // Keep the mouse facing approximately the same direction as the desk.
    wrist: clamp(-shoulderDelta - elbowDelta, -ARM_LIMITS.wrist, ARM_LIMITS.wrist),
  };
}

export function transformedJoints(shoulder: Point, elbow: Point, wrist: Point, angles: ArmAngles): { elbow: Point; wrist: Point } {
  const e = rotatePoint(elbow, shoulder, angles.shoulder);
  const w = rotatePoint(rotatePoint(wrist, elbow, angles.elbow), shoulder, angles.shoulder);
  return { elbow: e, wrist: w };
}
