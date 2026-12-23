/** Stable IDs keep existing settings and custom skins compatible across upgrades. */
export const BUILTIN_CHARACTERS = [
  { id: 'default', name: '치이카와', directory: null },
  { id: 'builtin-usagi', name: '우사기', directory: 'usagi' },
  { id: 'builtin-hachiware', name: '하치와레', directory: 'hachiware' },
  { id: 'builtin-momonga', name: '모몽가', directory: 'momonga' },
  { id: 'builtin-rakko', name: '랏코', directory: 'rakko' },
] as const;

export function isBuiltinSkinId(id: string): boolean {
  return BUILTIN_CHARACTERS.some(character => character.id === id);
}

export const CHARACTER_PREVIEW_SLOTS = [
  'base.png', 'pupil_left.png', 'pupil_right.png',
  'hand_left_idle.png', 'hand_right_idle.png',
] as const;
