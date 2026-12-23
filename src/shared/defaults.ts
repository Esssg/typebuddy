import type { AppSettings, KeyGroup } from './types';

export const DEFAULT_SETTINGS: AppSettings = {
  scale: 100, shake: 0, shakeOnKey: true, shakeOnClick: true,
  alwaysOnTop: true, positionLocked: false, openAtLogin: false, paused: false,
  keyboardEnabled: true, keyGroups: ['letters'], mouseButtonsEnabled: true,
  eyesEnabled: true, handEnabled: true, trackingSensitivity: 1,
  eyeRange: 9, handRange: 1, trackingScreen: 'pet', skinId: 'default',
};

export const KEY_GROUPS: { id: KeyGroup; label: string }[] = [
  { id: 'letters', label: '알파벳' }, { id: 'digits', label: '숫자' },
  { id: 'basic', label: '기본 특수키' }, { id: 'modifiers', label: '수식키' },
  { id: 'symbols', label: '기호' }, { id: 'navigation', label: '방향·편집키' },
  { id: 'function', label: '기능키' }, { id: 'numpad', label: '숫자패드' },
];

export interface KeyDefinition { code: string; label: string; group: KeyGroup; slot: string; arm: 'left' | 'right' }
const leftCharacterLetters = new Set('qwertasdfgzxcvb'.split(''));
const define = (code: string, label: string, group: KeyGroup, slot: string, arm: 'left' | 'right' = 'right'): KeyDefinition => ({ code, label, group, slot, arm });
export const KEY_DEFINITIONS: KeyDefinition[] = [
  ...'qwertyuiopasdfghjklzxcvbnm'.split('').map(k => define('Key' + k.toUpperCase(), k.toUpperCase(), 'letters', `key_${k}.png`, leftCharacterLetters.has(k) ? 'right' : 'left')),
  ...'1234567890'.split('').map(k => define('Digit' + k, k, 'digits', `key_digit_${k}.png`, '12345'.includes(k) ? 'right' : 'left')),
  ...[['Space','스페이스','space'],['Enter','Enter','enter'],['Backspace','⌫','backspace'],['Tab','Tab','tab'],['Escape','Esc','escape']].map(([c,l,f]) => define(c,l,'basic',`key_${f}.png`)),
  ...['Shift','Control','Alt','Meta'].flatMap(c => ['Left','Right'].map(s => define(c+s, `${c==='Meta' ? '⌘ / Win' : c} ${s==='Left'?'왼쪽':'오른쪽'}`, 'modifiers', `key_${c.toLowerCase()}_${s.toLowerCase()}.png`, s==='Left'?'right':'left'))),
  ...[['Backquote','`'],['Minus','-'],['Equal','='],['BracketLeft','['],['BracketRight',']'],['Backslash','\\'],['Semicolon',';'],['Quote',"'"],['Comma',','],['Period','.'],['Slash','/']].map(([c,l]) => define(c,l,'symbols',`key_${c.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase()}.png`)),
  ...[['ArrowUp','↑'],['ArrowDown','↓'],['ArrowLeft','←'],['ArrowRight','→'],['Insert','Insert'],['Delete','Delete'],['Home','Home'],['End','End'],['PageUp','Page Up'],['PageDown','Page Down']].map(([c,l]) => define(c,l,'navigation',`key_${c.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase()}.png`)),
  ...Array.from({length:12}, (_,i) => define(`F${i+1}`,`F${i+1}`,'function',`key_f${i+1}.png`)),
  ...Array.from({length:10},(_,i) => define(`Numpad${i}`,`Num ${i}`,'numpad',`key_numpad_${i}.png`)),
  ...[['Decimal','.'],['Add','+'],['Subtract','−'],['Multiply','×'],['Divide','÷'],['Enter','Enter']].map(([c,l]) => define('Numpad'+c,'Num '+l,'numpad',`key_numpad_${c.toLowerCase()}.png`)),
  define('NumLock','Num Lock','numpad','key_num_lock.png'),
  define('CapsLock','Caps Lock','basic','key_caps_lock.png'),
  define('PrintScreen','Print Screen','basic','key_print_screen.png'),
  define('ScrollLock','Scroll Lock','basic','key_scroll_lock.png'),
  define('Pause','Pause','basic','key_pause.png'),
  define('ContextMenu','메뉴','basic','key_context_menu.png'),
];
export const CORE_SLOTS = [
  ['base.png','몸·책상'], ['pupil_left.png','왼쪽 눈동자'], ['pupil_right.png','오른쪽 눈동자'],
  ['hand_left_idle.png','왼팔 기본'], ['hand_right_idle.png','오른팔 기본'],
  ['mouse_upper_arm.png','마우스 위팔'], ['mouse_forearm.png','마우스 아래팔'], ['mouse_hand.png','마우스 손'],
] as const;
export const MOUSE_SLOTS = [
  ['mouse_left_down.png','왼쪽 클릭'], ['mouse_right_down.png','오른쪽 클릭'],
  ['mouse_middle_down.png','가운데 클릭'], ['mouse_wheel_up.png','위로 스크롤'], ['mouse_wheel_down.png','아래로 스크롤'],
  ['foreground.png','앞쪽 겹침 이미지'],
] as const;

export function keyEnabled(code: string, settings: AppSettings): boolean {
  return settings.keyboardEnabled && KEY_DEFINITIONS.some(k => k.code === code && settings.keyGroups.includes(k.group));
}
