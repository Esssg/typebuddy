import type { Point } from '../shared/types';

export interface ArmAttachment {
  kind: 'attached';
  matrix: [number, number, number, number, number, number];
  boundary: Point;
  normal: Point;
  shoulder: Point;
}

/** Move the shoulder while keeping the hand and its surrounding artwork fixed. */
export function attachArm(source: Point, shoulder: Point, contact: Point, keepHand = 25): ArmAttachment | null {
  const dx = shoulder[0] - source[0], dy = shoulder[1] - source[1];
  const length = Math.hypot(source[0] - contact[0], source[1] - contact[1]);
  if (Math.hypot(dx, dy) < 0.001 || length < 0.001) return null;
  const normal: Point = [(source[0] - contact[0]) / length, (source[1] - contact[1]) / length];
  const protect = Math.min(keepHand, length * 0.45);
  const boundary: Point = [contact[0] + normal[0] * protect, contact[1] + normal[1] * protect];
  const remaining = length - protect;
  const nx = normal[0] / remaining, ny = normal[1] / remaining;
  const offset = nx * boundary[0] + ny * boundary[1];
  return {
    kind: 'attached',
    matrix: [1 + dx * nx, dy * nx, dx * ny, 1 + dy * ny, -dx * offset, -dy * offset],
    boundary, normal, shoulder: [...shoulder],
  };
}

export interface ArmSegment {
  kind: 'segment';
  matrix: [number, number, number, number, number, number];
  shoulder: Point;
  normal: Point;
  clipRoot: boolean;
}

/** Place a whole arm segment at two joints, preserving its width through turns. */
export function placeArmSegment(sourceStart: Point, sourceEnd: Point, start: Point, end: Point, clipRoot = false): ArmSegment | null {
  const length = Math.hypot(sourceStart[0] - sourceEnd[0], sourceStart[1] - sourceEnd[1]);
  const reach = Math.hypot(start[0] - end[0], start[1] - end[1]);
  if (length < 0.001 || reach < 0.001) return null;
  const ux = (sourceStart[0] - sourceEnd[0]) / length, uy = (sourceStart[1] - sourceEnd[1]) / length;
  const tx = (start[0] - end[0]) / reach, ty = (start[1] - end[1]) / reach;
  const scale = reach / length;
  const a = scale * tx * ux + ty * uy, c = scale * tx * uy - ty * ux;
  const b = scale * ty * ux - tx * uy, d = scale * ty * uy + tx * ux;
  return {
    kind: 'segment',
    matrix: [a, b, c, d, end[0] - a * sourceEnd[0] - c * sourceEnd[1], end[1] - b * sourceEnd[0] - d * sourceEnd[1]],
    shoulder: [...start], normal: [tx, ty], clipRoot,
  };
}

export function attachmentPoint(point: Point, attachment: ArmAttachment | null): Point {
  if (!attachment) return [...point];
  const { boundary, normal, matrix: [a, b, c, d, e, f] } = attachment;
  if ((point[0] - boundary[0]) * normal[0] + (point[1] - boundary[1]) * normal[1] <= 0) return [...point];
  return [a * point[0] + c * point[1] + e, b * point[0] + d * point[1] + f];
}
