import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { DEFAULT_SETTINGS, CORE_SLOTS, MOUSE_SLOTS, KEY_DEFINITIONS } from '../shared/defaults';
import { BUILTIN_CHARACTERS, CHARACTER_PREVIEW_SLOTS, isBuiltinSkinId } from '../shared/characters';
import type { AppSettings, Skin, SkinRig, SkinSummary, SkinAsset, RigPatch, AssetTransform } from '../shared/types';
import { ALLOWED_SLOTS, record, settingsPatch, validId, validName, validSlot, validTransform, rigPatch, mergeRig, validatePNG } from './validation';

interface StoredAsset extends AssetTransform { file: string }
interface StoredSkin { version: 1; id: string; name: string; rig: SkinRig; assets: Record<string, StoredAsset> }
interface SkinPackage { format: 'typebuddy-skin'; version: 1; name: string; rig: SkinRig; assets: Record<string, StoredAsset & { data: string }> }
export interface WindowPosition { x: number; y: number }
const IDENTITY: AssetTransform = { offsetX: 0, offsetY: 0, scale: 1 };
const MAX_PACKAGE = 64 * 1024 * 1024;

export async function atomicJSON(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try { await fs.writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600 }); await fs.rename(temp, file); }
  catch (error) { await fs.rm(temp, { force: true }).catch(() => {}); throw error; }
}

export class AppStore {
  settings: AppSettings = structuredClone(DEFAULT_SETTINGS);
  position?: WindowPosition;
  private skins = new Map<string, StoredSkin>();
  private pending: Promise<unknown> = Promise.resolve();
  constructor(readonly root: string, readonly bundled: string) {}
  private skinDir(id: string): string {
    const character = BUILTIN_CHARACTERS.find(item => item.id === id);
    if (character) return character.directory ? path.join(this.bundled, '..', 'characters', character.directory) : this.bundled;
    return path.join(this.root, 'skins', validId(id));
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.pending.then(fn);
    this.pending = result.catch(() => {});
    return result;
  }
  async init(): Promise<void> {
    await fs.mkdir(path.join(this.root, 'skins'), { recursive: true });
    const skeleton: SkinRig = {
      canvas: { width: 1024, height: 1024 },
      pivots: { shoulder_left:[400,615], shoulder_right:[606,615], mouse_elbow:[344.35,646.48], mouse_wrist:[303.97,659.52] },
      eyes: [{side:'left',center:[407.82,331.41]},{side:'right',center:[614.54,333.05]}], mouse_arm_side:'left', keys:{},
    };
    for (const character of BUILTIN_CHARACTERS) {
      const directory = this.skinDir(character.id);
      const raw = record(JSON.parse(await fs.readFile(path.join(directory, 'rig.json'), 'utf8')));
      const rawKeys = record(raw.keys), keys: SkinRig['keys'] = {};
      for (const def of KEY_DEFINITIONS) {
        const key = def.code.startsWith('Key') ? def.code.slice(3).toLowerCase() : def.code;
        if (rawKeys[key]) keys[def.code] = rawKeys[key] as SkinRig['keys'][string];
      }
      const builtin: StoredSkin = { version: 1, id: character.id, name: character.name, rig: mergeRig(skeleton, rigPatch({ ...raw, keys })), assets: {} };
      for (const name of await fs.readdir(directory)) {
        if (ALLOWED_SLOTS.has(name)) builtin.assets[name] = { file: name, ...IDENTITY };
      }
      this.skins.set(character.id, builtin);
    }
    for (const id of await fs.readdir(path.join(this.root, 'skins'))) {
      try {
        validId(id);
        if (isBuiltinSkinId(id)) continue;
        const data = record(JSON.parse(await fs.readFile(path.join(this.skinDir(id), 'skin.json'), 'utf8')));
        const skin = await this.validateStoredSkin(data, id, skeleton);
        this.skins.set(id, skin);
      } catch { /* A malformed imported folder must not stop the bundled pet. */ }
    }
    try {
      const data = record(JSON.parse(await fs.readFile(path.join(this.root, 'settings.json'), 'utf8')));
      this.settings = { ...this.settings, ...settingsPatch(data) };
    } catch { /* Missing or invalid settings fall back to safe defaults. */ }
    if (!this.skins.has(this.settings.skinId)) this.settings.skinId = 'default';
    try {
      const pos = JSON.parse(await fs.readFile(path.join(this.root, 'position.json'), 'utf8'));
      if (Number.isFinite(pos.x) && Number.isFinite(pos.y) && Math.abs(pos.x)<100000 && Math.abs(pos.y)<100000) this.position = {x:pos.x,y:pos.y};
    } catch { /* Fresh installation. */ }
  }
  private async validateStoredSkin(data: Record<string, unknown>, id: string, fallback: SkinRig): Promise<StoredSkin> {
    if (data.version !== 1) throw new Error('지원하지 않는 스킨 버전입니다.');
    const skin: StoredSkin = { version: 1, id, name: validName(data.name), rig: mergeRig(fallback, rigPatch(data.rig)), assets: {} };
    for (const [slot, raw] of Object.entries(record(data.assets))) {
      validSlot(slot);
      const item = record(raw), file = item.file;
      if (typeof file !== 'string' || !/^[a-zA-Z0-9_-]+\.png$/.test(file)) throw new Error('이미지 경로가 올바르지 않습니다.');
      const bytes = await fs.readFile(path.join(this.skinDir(id), file));
      validatePNG(bytes);
      skin.assets[slot] = { file, ...validTransform(item) };
    }
    return skin;
  }
  list(): SkinSummary[] {
    return [...this.skins.values()].map(stored => {
      const summary: SkinSummary = { id: stored.id, name: stored.name, builtin: isBuiltinSkinId(stored.id) };
      if (summary.builtin) {
        const skin = this.view(stored);
        summary.preview = { rig: { ...skin.rig, keys: {} }, assets: Object.fromEntries(
          CHARACTER_PREVIEW_SLOTS.filter(slot => skin.assets[slot]).map(slot => [slot, skin.assets[slot]]),
        ) };
      }
      return summary;
    });
  }
  current(): Skin { return this.view(this.skins.get(this.settings.skinId)!); }
  private view(stored: StoredSkin): Skin {
    const assets: Record<string, SkinAsset> = {};
    for (const [slot, item] of Object.entries(stored.assets)) assets[slot] = { ...item, url: `typebuddy-asset://skin/${stored.id}/${slot}?v=${encodeURIComponent(item.file)}` };
    return { id: stored.id, name: stored.name, builtin: isBuiltinSkinId(stored.id), rig: structuredClone(stored.rig), assets };
  }
  resolveAsset(id: string, slot: string): string | undefined {
    if (!this.skins.has(id) || !ALLOWED_SLOTS.has(slot)) return;
    const item = this.skins.get(id)?.assets[slot];
    return item ? path.join(this.skinDir(id), item.file) : undefined;
  }
  updateSettings(patch: Partial<AppSettings>): Promise<void> {
    return this.serial(async () => {
      const validated = settingsPatch(patch);
      if (validated.skinId && !this.skins.has(validated.skinId)) throw new Error('스킨을 찾을 수 없습니다.');
      const next = { ...this.settings, ...validated };
      await atomicJSON(path.join(this.root, 'settings.json'), next);
      this.settings = next;
    });
  }
  savePosition(position: WindowPosition): Promise<void> {
    return this.serial(async () => { await atomicJSON(path.join(this.root,'position.json'), position); this.position = position; });
  }
  private async saveSkin(skin: StoredSkin): Promise<void> {
    await atomicJSON(path.join(this.skinDir(skin.id), 'skin.json'), skin);
    this.skins.set(skin.id, skin);
  }
  private async copyCurrent(name: string): Promise<StoredSkin> {
    const original = this.skins.get(this.settings.skinId)!;
    const skin = structuredClone(original);
    skin.id = 'skin-' + randomUUID(); skin.name = validName(name);
    await fs.mkdir(this.skinDir(skin.id), { recursive: true });
    try {
      for (const asset of Object.values(skin.assets)) await fs.copyFile(path.join(this.skinDir(original.id), asset.file), path.join(this.skinDir(skin.id), asset.file));
      await this.saveSkin(skin);
      const next = { ...this.settings, skinId: skin.id };
      await atomicJSON(path.join(this.root,'settings.json'), next); this.settings = next;
      return skin;
    } catch (error) { await fs.rm(this.skinDir(skin.id), {recursive:true,force:true}); this.skins.delete(skin.id); throw error; }
  }
  private async editable(): Promise<StoredSkin> {
    const skin = this.skins.get(this.settings.skinId)!;
    return isBuiltinSkinId(skin.id) ? this.copyCurrent(`${skin.name} 사본`) : structuredClone(skin);
  }
  createSkin(name: string): Promise<void> {
    return this.serial(async () => {
      const skin:StoredSkin={version:1,id:'skin-'+randomUUID(),name:validName(name),rig:structuredClone(this.skins.get(this.settings.skinId)!.rig),assets:{}};
      await this.saveSkin(skin);
      const next={...this.settings,skinId:skin.id};await atomicJSON(path.join(this.root,'settings.json'),next);this.settings=next;
    });
  }
  duplicateSkin(name:string):Promise<void>{return this.serial(async()=>{await this.copyCurrent(validName(name));});}
  async flush():Promise<void>{await this.pending;}
  renameSkin(name: string): Promise<void> { return this.serial(async () => { const checked=validName(name); const s=await this.editable(); s.name=checked; await this.saveSkin(s); }); }
  setAsset(slot: string, buffer: Buffer): Promise<void> {
    return this.serial(async () => {
      validSlot(slot); validatePNG(buffer);
      const skin = await this.editable();
      const file = slot.replace('.png','') + '-' + randomUUID() + '.png';
      await fs.writeFile(path.join(this.skinDir(skin.id), file), buffer);
      skin.assets[slot] = { ...IDENTITY, ...skin.assets[slot], file };
      const def=KEY_DEFINITIONS.find(k=>k.slot===slot);
      if (def && !skin.rig.keys[def.code]) skin.rig.keys[def.code] = { file: slot, arm: def.arm };
      await this.saveSkin(skin);
    });
  }
  setAssets(buffers: Record<string, Buffer>): Promise<void> {
    return this.serial(async () => {
      for (const [slot, data] of Object.entries(buffers)) { validSlot(slot); validatePNG(data); }
      const skin=await this.editable();
      for (const [slot, data] of Object.entries(buffers)) {
        const file=slot.replace('.png','')+'-'+randomUUID()+'.png';
        await fs.writeFile(path.join(this.skinDir(skin.id),file),data);
        skin.assets[slot]={file,...IDENTITY};
        const def=KEY_DEFINITIONS.find(k=>k.slot===slot);
        if(def&&!skin.rig.keys[def.code])skin.rig.keys[def.code]={file:slot,arm:def.arm};
      }
      await this.saveSkin(skin);
    });
  }
  clearAsset(slot: string): Promise<void> {
    return this.serial(async () => {
      validSlot(slot);
      if(slot==='base.png')throw new Error('몸 이미지는 삭제 대신 교체해 주세요.');
      const skin=await this.editable(); delete skin.assets[slot]; await this.saveSkin(skin);
    });
  }
  patchAsset(slot: string, patch: Partial<AssetTransform>): Promise<void> {
    return this.serial(async () => {
      validSlot(slot); const current=this.skins.get(this.settings.skinId)!;
      if(!current.assets[slot])throw new Error('먼저 이미지를 등록해 주세요.');
      const checked=validTransform({...current.assets[slot],...patch});
      const skin=await this.editable();
      skin.assets[slot]={...skin.assets[slot],...checked}; await this.saveSkin(skin);
    });
  }
  patchRig(patch: RigPatch): Promise<void> {
    return this.serial(async () => { const checked=rigPatch(patch), skin=await this.editable(); skin.rig=mergeRig(skin.rig,checked); await this.saveSkin(skin); });
  }
  async exportPackage(): Promise<Buffer> {
    await this.pending;
    const skin=this.skins.get(this.settings.skinId)!;
    if(!skin.assets['base.png'])throw new Error('먼저 몸 이미지를 등록한 뒤 스킨을 내보내 주세요.');
    const data: SkinPackage={format:'typebuddy-skin',version:1,name:skin.name,rig:skin.rig,assets:{}};
    for(const [slot,a] of Object.entries(skin.assets))data.assets[slot]={...a,data:(await fs.readFile(path.join(this.skinDir(skin.id),a.file))).toString('base64')};
    const bytes=Buffer.from(JSON.stringify(data));
    if(bytes.length>MAX_PACKAGE)throw new Error('스킨이 너무 큽니다. 이미지 크기를 줄여 주세요.');
    return bytes;
  }
  importPackage(bytes: Buffer): Promise<void> {
    return this.serial(async () => {
      if(bytes.length>MAX_PACKAGE)throw new Error('64MB 이하의 스킨 파일을 선택해 주세요.');
      const data=record(JSON.parse(bytes.toString('utf8')));
      if(data.format!=='typebuddy-skin'||data.version!==1)throw new Error('지원하는 TypeBuddy 스킨 파일이 아닙니다.');
      const checkedRig=rigPatch(data.rig), name=validName(data.name);
      const buffers:Record<string,{bytes:Buffer;transform:AssetTransform}>={};
      for(const [slot,raw] of Object.entries(record(data.assets))){
        validSlot(slot); const a=record(raw);
        if(typeof a.data!=='string'||a.data.length>12*1024*1024||!/^[A-Za-z0-9+/]*={0,2}$/.test(a.data))throw new Error('이미지 데이터가 올바르지 않습니다.');
        const buffer=Buffer.from(a.data,'base64');validatePNG(buffer);buffers[slot]={bytes:buffer,transform:validTransform(a)};
      }
      if(!buffers['base.png'])throw new Error('몸 이미지가 없는 스킨입니다.');
      const skin:StoredSkin={version:1,id:'skin-'+randomUUID(),name,rig:mergeRig(this.skins.get('default')!.rig,checkedRig),assets:{}};
      await fs.mkdir(this.skinDir(skin.id),{recursive:true});
      try{
        for(const [slot,item]of Object.entries(buffers)){
          await fs.writeFile(path.join(this.skinDir(skin.id),slot),item.bytes);skin.assets[slot]={file:slot,...item.transform};
        }
        await this.saveSkin(skin);
        const next={...this.settings,skinId:skin.id}; await atomicJSON(path.join(this.root,'settings.json'),next);this.settings=next;
      }catch(error){this.skins.delete(skin.id);await fs.rm(this.skinDir(skin.id),{recursive:true,force:true});throw error;}
    });
  }
  checklist(): string {
    const s=this.current();
    const slots=[...CORE_SLOTS.map(([slot,label])=>({slot,label})),...KEY_DEFINITIONS.filter(k=>this.settings.keyGroups.includes(k.group)).map(k=>({slot:k.slot,label:k.label})),...MOUSE_SLOTS.map(([slot,label])=>({slot,label}))];
    return ['TypeBuddy 이미지 준비 목록',`스킨: ${s.name}`,'투명 PNG / 동일 캔버스 / 화면 기준 좌우 / 키별 팔 한 장',`기준 크기: ${s.rig.canvas.width} × ${s.rig.canvas.height}`,'',...slots.map(x=>`${s.assets[x.slot]?'[등록됨]':'[미등록]'} ${x.slot} — ${x.label}`)].join('\n');
  }
}
