export type Point = [number, number];
export type ArmSide = 'left' | 'right';
export type KeyGroup = 'letters' | 'digits' | 'basic' | 'modifiers' | 'symbols' | 'navigation' | 'function' | 'numpad';

export interface AppSettings {
  scale: number;
  shake: number;
  shakeOnKey: boolean;
  shakeOnClick: boolean;
  alwaysOnTop: boolean;
  positionLocked: boolean;
  openAtLogin: boolean;
  paused: boolean;
  keyboardEnabled: boolean;
  keyGroups: KeyGroup[];
  mouseButtonsEnabled: boolean;
  eyesEnabled: boolean;
  handEnabled: boolean;
  trackingSensitivity: number;
  eyeRange: number;
  handRange: number;
  trackingScreen: 'pet' | 'all';
  skinId: string;
}

export interface AssetTransform { offsetX: number; offsetY: number; scale: number }
export interface SkinAsset extends AssetTransform { file: string; url: string }
export interface KeyPose {
  file: string;
  arm: ArmSide;
  shoulder?: Point;
  contact?: Point;
  key_polygon?: Point[];
}
export interface SkinRig {
  canvas: { width: number; height: number };
  pivots: { shoulder_left: Point; shoulder_right: Point; mouse_elbow: Point; mouse_wrist: Point };
  eyes: { side: ArmSide; center: Point }[];
  mouse_arm_side: ArmSide;
  keys: Record<string, KeyPose>;
  arm_attachment?: {
    source_shoulders: Record<ArmSide, Point>;
    idle_contacts: Record<ArmSide, Point>;
    source_mouse_joints?: { elbow: Point; wrist: Point };
  };
}
export interface Skin {
  id: string;
  name: string;
  builtin: boolean;
  assets: Record<string, SkinAsset>;
  rig: SkinRig;
}
export interface SkinSummary { id: string; name: string; builtin: boolean; preview?: Pick<Skin, 'assets' | 'rig'> }

export type InputEvent =
  | { type: 'key'; phase: 'down' | 'up'; code: string; repeat?: boolean }
  | { type: 'button'; phase: 'down' | 'up'; button: 'left' | 'right' | 'middle' }
  | { type: 'wheel'; direction: 'up' | 'down' }
  | { type: 'pointer'; x: number; y: number; localX?: number; localY?: number; moved?: boolean }
  | { type: 'reset'; preservePose?: boolean };

export interface InputStatus {
  state: 'starting' | 'ready' | 'permission-required' | 'unavailable' | 'error';
  message: string;
}
export interface AppState {
  revision?: number;
  settings: AppSettings;
  skin: Skin;
  skins: SkinSummary[];
  inputStatus: InputStatus;
  platform: 'darwin' | 'win32' | 'linux';
  version: string;
  loginStatus: 'enabled' | 'disabled' | 'requires-approval';
}
export interface ActionResult { ok: boolean; message?: string; cancelled?: boolean }
export type RigPatch = Partial<Omit<SkinRig, 'pivots' | 'keys'>> & {
  pivots?: Partial<SkinRig['pivots']>;
  keys?: Record<string, KeyPose | null>;
};
export interface TypeBuddyAPI {
  getState(): Promise<AppState>;
  onState(callback: (state: AppState) => void): () => void;
  onInput(callback: (event: InputEvent) => void): () => void;
  settingsKey(event: Extract<InputEvent, { type: 'key' }>): void;
  updateSettings(patch: Partial<AppSettings>): Promise<AppState>;
  openSettings(): Promise<void>;
  showPetMenu(): Promise<void>;
  dragStart(): Promise<void>;
  dragMove(delta: { x: number; y: number }): void;
  dragEnd(): Promise<void>;
  setInteractive(interactive: boolean): void;
  resetPosition(): Promise<void>;
  pickAsset(slot: string): Promise<ActionResult>;
  importAssets(): Promise<ActionResult>;
  clearAsset(slot: string): Promise<ActionResult>;
  patchAsset(slot: string, patch: Partial<AssetTransform>): Promise<AppState>;
  patchRig(patch: RigPatch): Promise<AppState>;
  createSkin(name: string): Promise<AppState>;
  duplicateSkin(name: string): Promise<AppState>;
  renameSkin(name: string): Promise<AppState>;
  selectSkin(id: string): Promise<AppState>;
  importSkin(): Promise<ActionResult>;
  exportSkin(): Promise<ActionResult>;
  exportChecklist(): Promise<ActionResult>;
  permission(action: 'request' | 'settings' | 'retry'): Promise<ActionResult>;
  resetSettings(section: 'basic' | 'input' | 'all'): Promise<AppState>;
  checkUpdate(): Promise<ActionResult>;
  quit(): Promise<void>;
}

declare global {
  interface Window { typebuddy: TypeBuddyAPI }
}
