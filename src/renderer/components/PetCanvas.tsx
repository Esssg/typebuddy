import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { AppSettings, InputEvent, Point, Skin, SkinAsset } from '../../shared/types';
import { clamp, createInputState, keyForArm, mouseHandAsset, reduceInput, shakeTransform } from '../../core/input';
import type { PetInputState } from '../../core/input';
import { solveArm } from '../../core/kinematics';
import { attachArm, placeArmSegment, type ArmAttachment, type ArmSegment } from '../../core/arm-attachment';

export interface PetCanvasHandle {
  consume(event: InputEvent): void;
  reset(): void;
  hitTest(clientX: number, clientY: number): boolean;
}
export interface PetCanvasProps {
  skin: Skin;
  settings: AppSettings;
  className?: string;
  style?: CSSProperties;
  onHitTest?: (interactive: boolean) => void;
  onReady?: () => void;
}

interface Sprite { source: CanvasImageSource; x: number; y: number; width: number; height: number }
const spriteCache = new Map<string, Promise<Sprite | null>>();

/** Trim transparent padding in memory. Uploaded files retain their full canvas. */
function loadSprite(url: string): Promise<Sprite | null> {
  const found = spriteCache.get(url);
  if (found) return found;
  const result = new Promise<Sprite | null>(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = async () => {
      const width = image.naturalWidth, height = image.naturalHeight;
      const scratch = document.createElement('canvas');
      scratch.width = width; scratch.height = height;
      const ctx = scratch.getContext('2d', { willReadFrequently: true });
      if (!ctx) { resolve({ source: image, x: 0, y: 0, width, height }); return; }
      try {
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, width, height).data;
        let minX = width, minY = height, maxX = -1, maxY = -1;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          if (pixels[(y * width + x) * 4 + 3] > 0) {
            minX = Math.min(minX, x); minY = Math.min(minY, y);
            maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
          }
        }
        if (maxX < 0) { resolve(null); return; }
        const cropWidth = maxX - minX + 1, cropHeight = maxY - minY + 1;
        if (typeof createImageBitmap === 'function') {
          const bitmap = await createImageBitmap(image, minX, minY, cropWidth, cropHeight);
          resolve({ source: bitmap, x: minX, y: minY, width: cropWidth, height: cropHeight });
        } else {
          const crop = document.createElement('canvas');
          crop.width = cropWidth; crop.height = cropHeight;
          crop.getContext('2d')?.drawImage(image, -minX, -minY);
          resolve({ source: crop, x: minX, y: minY, width: cropWidth, height: cropHeight });
        }
      } catch {
        resolve({ source: image, x: 0, y: 0, width, height });
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
  spriteCache.set(url, result);
  if (spriteCache.size > 180) spriteCache.delete(spriteCache.keys().next().value!);
  return result;
}

type SpritePlacement = ArmAttachment | ArmSegment;

function drawSprite(ctx: CanvasRenderingContext2D, sprite: Sprite, attachment?: SpritePlacement | null) {
  const draw = () => ctx.drawImage(sprite.source, sprite.x, sprite.y, sprite.width, sprite.height);
  if (!attachment) { draw(); return; }
  const { normal: [nx, ny] } = attachment;
  // Both halves meet on a line that the affine transform leaves unchanged.
  // The distal half contains the original hand, so keys and mouse stay in place.
  const extent = 32768;
  const clipHalf = ([x, y]: Point, direction: number) => {
    ctx.beginPath();
    ctx.moveTo(x - ny * extent, y + nx * extent);
    ctx.lineTo(x + ny * extent, y - nx * extent);
    ctx.lineTo(x + ny * extent + nx * extent * direction, y - nx * extent + ny * extent * direction);
    ctx.lineTo(x - ny * extent + nx * extent * direction, y + nx * extent + ny * extent * direction);
    ctx.closePath(); ctx.clip();
  };
  if (attachment.kind === 'segment') {
    ctx.save();
    if (attachment.clipRoot) clipHalf(attachment.shoulder, -1);
    ctx.transform(...attachment.matrix); draw();
    ctx.restore(); return;
  }
  for (const direction of [1, -1]) {
    ctx.save();
    clipHalf(attachment.boundary, direction);
    // Artwork behind the old root must not stretch past the new body joint.
    if (direction === 1) clipHalf(attachment.shoulder, -1);
    if (direction === 1) ctx.transform(...attachment.matrix);
    draw();
    ctx.restore();
  }
}

function transformAsset(ctx: CanvasRenderingContext2D, asset: SkinAsset, sprite: Sprite, canvas: { width: number; height: number }, attachment?: SpritePlacement | null) {
  const scale = clamp(asset.scale ?? 1, 0.1, 4);
  const cx = canvas.width / 2, cy = canvas.height / 2;
  ctx.save();
  ctx.translate(asset.offsetX || 0, asset.offsetY || 0);
  ctx.translate(cx, cy); ctx.scale(scale, scale); ctx.translate(-cx, -cy);
  drawSprite(ctx, sprite, attachment);
  ctx.restore();
}

function pivot(ctx: CanvasRenderingContext2D, point: Point, angle: number) {
  ctx.translate(point[0], point[1]); ctx.rotate(angle); ctx.translate(-point[0], -point[1]);
}

export const PetCanvas = forwardRef<PetCanvasHandle, PetCanvasProps>(function PetCanvas(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  const inputRef = useRef<PetInputState>(createInputState());
  const spritesRef = useRef<Record<string, Sprite | null>>({});
  const smoothRef = useRef<Point>([0, 0]);
  const frameRef = useRef<number>(0);
  const timeRef = useRef<number>(0);
  const mountedRef = useRef(true);
  const lastHitPointRef = useRef<Point | null>(null);
  const renderRef = useRef<(now: number) => void>(() => {});
  propsRef.current = props;

  const schedule = () => {
    if (!frameRef.current && mountedRef.current) frameRef.current = requestAnimationFrame(now => renderRef.current(now));
  };

  const hitTest = (clientX: number, clientY: number): boolean => {
    lastHitPointRef.current = [clientX, clientY];
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const bounds = canvas.getBoundingClientRect();
    const factor = Math.min(bounds.width / canvas.width, bounds.height / canvas.height);
    if (!factor) return false;
    const left = bounds.left + (bounds.width - canvas.width * factor) / 2;
    const top = bounds.top + (bounds.height - canvas.height * factor) / 2;
    const x = Math.floor((clientX - left) / factor), y = Math.floor((clientY - top) / factor);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return false;
    try { return (canvas.getContext('2d')?.getImageData(x, y, 1, 1).data[3] ?? 0) > 12; }
    catch { return true; }
  };

  useImperativeHandle(ref, () => ({
    consume(event) {
      const previous = inputRef.current;
      inputRef.current = reduceInput(previous, event, propsRef.current.settings, performance.now(), propsRef.current.skin.rig);
      if (inputRef.current !== previous) schedule();
    },
    reset() { inputRef.current = createInputState(); smoothRef.current = [0, 0]; schedule(); },
    hitTest,
  }), []);

  renderRef.current = now => {
    frameRef.current = 0;
    const canvas = canvasRef.current;
    if (!canvas || !mountedRef.current) return;
    const { skin, settings } = propsRef.current;
    const { width, height } = skin.rig.canvas;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const state = inputRef.current;
    const dt = timeRef.current ? Math.min(now - timeRef.current, 64) : 16;
    timeRef.current = now;
    const ease = 1 - Math.exp(-dt / 55);
    const target: Point = settings.paused ? [0, 0] : [
      clamp(state.pointer[0] * settings.trackingSensitivity, -1, 1),
      clamp(state.pointer[1] * settings.trackingSensitivity, -1, 1),
    ];
    smoothRef.current = [
      smoothRef.current[0] + (target[0] - smoothRef.current[0]) * ease,
      smoothRef.current[1] + (target[1] - smoothRef.current[1]) * ease,
    ];
    const pointer = smoothRef.current;
    const needsSmooth = Math.abs(pointer[0] - target[0]) + Math.abs(pointer[1] - target[1]) > 0.001;
    const shake = shakeTransform(state, settings, now);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2 + shake.x, height / 2 + shake.y);
    ctx.rotate(shake.rotation); ctx.translate(-width / 2, -height / 2);
    const draw = (file: string, offset: Point = [0, 0], attachment?: SpritePlacement | null): boolean => {
      const asset = skin.assets[file], sprite = spritesRef.current[file];
      if (!asset || !sprite) return false;
      ctx.save(); ctx.translate(offset[0], offset[1]);
      transformAsset(ctx, asset, sprite, skin.rig.canvas, attachment);
      ctx.restore(); return true;
    };
    draw('base.png');
    const eyeOffset: Point = settings.eyesEnabled && !settings.paused
      ? [pointer[0] * settings.eyeRange, pointer[1] * settings.eyeRange * 0.7] : [0, 0];
    for (const side of ['left', 'right'] as const) {
      const file = `pupil_${side}.png`;
      const sprite = spritesRef.current[file];
      const eye = skin.rig.eyes.find(item => item.side === side);
      const offset: Point = [...eyeOffset];
      if (eye && sprite) {
        offset[0] += eye.center[0] - (sprite.x + sprite.width / 2);
        offset[1] += eye.center[1] - (sprite.y + sprite.height / 2);
      }
      draw(file, offset);
    }
    const side = skin.rig.mouse_arm_side;
    const attachment = skin.rig.arm_attachment;
    const drawIdle = (arm: 'left' | 'right') => draw(`hand_${arm}_idle.png`, [0, 0], attachment && attachArm(
      attachment.source_shoulders[arm], skin.rig.pivots[`shoulder_${arm}`], attachment.idle_contacts[arm],
    ));
    const hasMouse = ['mouse_upper_arm.png', 'mouse_forearm.png', 'mouse_hand.png'].every(file => spritesRef.current[file]);
    for (const current of ['left', 'right'] as const) {
      const code = keyForArm(state, settings, skin.rig, current);
      const selected = code ? skin.rig.keys[code] : undefined;
      if (code) {
        const root = attachment && selected?.contact ? attachArm(
          selected.shoulder ?? attachment.source_shoulders[current], skin.rig.pivots[`shoulder_${current}`], selected.contact,
        ) : null;
        if (!selected || !draw(selected.file, [0, 0], root)) drawIdle(current);
      } else if (hasMouse && current === side) {
        const pivots = skin.rig.pivots;
        const shoulder = pivots[`shoulder_${side}`], elbow = pivots.mouse_elbow, wrist = pivots.mouse_wrist;
        const sourceJoints = attachment?.source_mouse_joints;
        const handRange = settings.handEnabled && !settings.paused ? settings.handRange : 0;
        const arm = solveArm(shoulder, elbow, wrist, [
          wrist[0] + pointer[0] * width * 0.018 * handRange,
          wrist[1] + pointer[1] * height * 0.013 * handRange,
        ]);
        ctx.save();
        pivot(ctx, shoulder, arm.shoulder);
        const upper = attachment ? (sourceJoints
          ? placeArmSegment(attachment.source_shoulders[side], sourceJoints.elbow, shoulder, elbow, true)
          : attachArm(attachment.source_shoulders[side], shoulder, elbow, 10)) : null;
        draw('mouse_upper_arm.png', [0, 0], upper);
        pivot(ctx, elbow, arm.elbow);
        draw('mouse_forearm.png', [0, 0], sourceJoints && placeArmSegment(sourceJoints.elbow, sourceJoints.wrist, elbow, wrist));
        pivot(ctx, wrist, arm.wrist);
        const hand = mouseHandAsset(state, settings, now);
        if (!draw(hand)) draw('mouse_hand.png');
        ctx.restore();
      } else drawIdle(current);
    }
    draw('foreground.png');
    ctx.restore();
    const lastHit = lastHitPointRef.current;
    if (lastHit) propsRef.current.onHitTest?.(hitTest(lastHit[0], lastHit[1]));
    if (needsSmooth || shake.active || (state.wheel !== null && now < state.wheelUntil)) schedule();
  };

  const assetSignature = Object.entries(props.skin.assets).map(([file, asset]) => `${file}:${asset.url}`).join('|');
  useEffect(() => {
    let cancelled = false;
    Promise.all(Object.entries(props.skin.assets).map(async ([file, asset]) => [file, await loadSprite(asset.url)] as const)).then(entries => {
      if (cancelled) return;
      spritesRef.current = Object.fromEntries(entries);
      schedule();
      propsRef.current.onReady?.();
    });
    return () => { cancelled = true; };
  }, [props.skin.id, assetSignature]);

  useEffect(() => {
    if (props.settings.paused || !props.settings.keyboardEnabled) {
      inputRef.current = createInputState(inputRef.current.pointer);
    }
    schedule();
  }, [props.settings, props.skin]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; cancelAnimationFrame(frameRef.current); frameRef.current = 0; };
  }, []);

  return <canvas
    ref={canvasRef}
    className={props.className}
    width={props.skin.rig.canvas.width}
    height={props.skin.rig.canvas.height}
    aria-label={`${props.skin.name} 캐릭터`}
    style={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain', ...props.style }}
    onMouseMove={event => propsRef.current.onHitTest?.(hitTest(event.clientX, event.clientY))}
    onMouseLeave={() => propsRef.current.onHitTest?.(false)}
  />;
});

export default PetCanvas;
