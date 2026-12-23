import { KEY_DEFINITIONS, keyEnabled } from '../shared/defaults';
import type { AppSettings, ArmSide, InputEvent, Point, SkinRig } from '../shared/types';

type PoseRig = Pick<SkinRig, 'keys' | 'mouse_arm_side'>;
const DEFAULT_POSE_RIG: PoseRig = { keys: {}, mouse_arm_side: 'left' };

export interface PetInputState {
  pressed: string[];
  poses: Record<ArmSide, string | null>;
  mouseActive: boolean;
  buttons: ('left' | 'right' | 'middle')[];
  pointer: Point;
  wheel: 'up' | 'down' | null;
  wheelUntil: number;
  shakeAt: number | null;
}

export const WHEEL_DURATION = 150;
export const SHAKE_DURATION = 260;

export function createInputState(pointer: Point = [0, 0]): PetInputState {
  return { pressed: [], poses: { left: null, right: null }, mouseActive: true, buttons: [], pointer, wheel: null, wheelUntil: 0, shakeAt: null };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));
}

/** Physical keys are held in press order. OS repeat never changes that order. */
export function armForCode(code: string, rig: PoseRig): ArmSide | undefined {
  return rig.keys[code]?.arm ?? KEY_DEFINITIONS.find(key => key.code === code)?.arm;
}

export function reduceInput(state: PetInputState, event: InputEvent, settings: AppSettings, now: number, rig: PoseRig = DEFAULT_POSE_RIG): PetInputState {
  if (event.type === 'reset') {
    const cleared = createInputState(state.pointer);
    return event.preservePose ? { ...cleared, poses: { ...state.poses }, mouseActive: state.mouseActive } : cleared;
  }
  if (settings.paused) return createInputState();
  if (event.type === 'pointer') {
    const pointer: Point = [clamp(event.x, -1, 1), clamp(event.y, -1, 1)];
    const changed = pointer[0] !== state.pointer[0] || pointer[1] !== state.pointer[1];
    // Bounds changes and initial cursor sync are not user mouse activity.
    const moved = event.moved ?? changed;
    const mouseActive = state.mouseActive || (settings.handEnabled && moved);
    return !changed && mouseActive === state.mouseActive ? state : { ...state, pointer, mouseActive };
  }
  if (event.type === 'key') {
    if (event.phase === 'up') return state.pressed.includes(event.code) ? { ...state, pressed: state.pressed.filter(code => code !== event.code) } : state;
    if (!keyEnabled(event.code, settings) || state.pressed.includes(event.code) || event.repeat) return state;
    const side = armForCode(event.code, rig);
    return {
      ...state,
      pressed: [...state.pressed, event.code],
      poses: side ? { ...state.poses, [side]: event.code } : state.poses,
      mouseActive: side === rig.mouse_arm_side ? false : state.mouseActive,
      shakeAt: settings.shakeOnKey && settings.shake > 0 ? now : state.shakeAt,
    };
  }
  if (event.type === 'button') {
    if (event.phase === 'up') return state.buttons.includes(event.button) ? { ...state, buttons: state.buttons.filter(button => button !== event.button) } : state;
    if (!settings.mouseButtonsEnabled || state.buttons.includes(event.button)) return state;
    return {
      ...state,
      buttons: [...state.buttons, event.button],
      mouseActive: true,
      shakeAt: settings.shakeOnClick && settings.shake > 0 ? now : state.shakeAt,
    };
  }
  if (event.type === 'wheel' && settings.mouseButtonsEnabled) {
    return { ...state, mouseActive: true, wheel: event.direction, wheelUntil: now + WHEEL_DURATION };
  }
  return state;
}

/** A key release changes physical state, never the resting position of a hand. */
export function keyForArm(state: PetInputState, settings: AppSettings, rig: PoseRig, side: ArmSide): string | null {
  if (settings.paused || !settings.keyboardEnabled) return null;
  const code = state.poses[side];
  if (!code || !keyEnabled(code, settings) || armForCode(code, rig) !== side) return null;
  const holding = state.pressed.some(key => keyEnabled(key, settings) && armForCode(key, rig) === side);
  if (side === rig.mouse_arm_side && state.mouseActive && !holding) return null;
  return code;
}

export function activeKey(state: PetInputState, settings: AppSettings): string | null {
  if (settings.paused) return null;
  for (let i = state.pressed.length - 1; i >= 0; i--) {
    if (keyEnabled(state.pressed[i], settings)) return state.pressed[i];
  }
  return null;
}

export function mouseHandAsset(state: PetInputState, settings: AppSettings, now: number): string {
  if (settings.paused || !settings.mouseButtonsEnabled) return 'mouse_hand.png';
  const last = state.buttons[state.buttons.length - 1];
  if (last) return `mouse_${last}_down.png`;
  if (state.wheel && now < state.wheelUntil) return `mouse_wheel_${state.wheel}.png`;
  return 'mouse_hand.png';
}

/** Returns the transform for this frame, rather than enqueueing an animation. */
export function shakeTransform(state: PetInputState, settings: AppSettings, now: number): { x: number; y: number; rotation: number; active: boolean } {
  const elapsed = state.shakeAt === null ? SHAKE_DURATION : now - state.shakeAt;
  if (settings.paused || !settings.shake || elapsed < 0 || elapsed >= SHAKE_DURATION) {
    return { x: 0, y: 0, rotation: 0, active: false };
  }
  const progress = elapsed / SHAKE_DURATION;
  const strength = clamp(settings.shake, 0, 100) / 100;
  const envelope = (1 - progress) ** 2;
  const wave = Math.sin(progress * Math.PI * 6);
  return {
    x: wave * 12 * strength * envelope,
    y: Math.sin(progress * Math.PI * 4) * 5 * strength * envelope,
    rotation: wave * 0.018 * strength * envelope,
    active: true,
  };
}

export function poseForCode(rig: SkinRig, code: string | null) {
  if (!code) return null;
  return rig.keys[code] ?? null;
}
