import { CORE_SLOTS, DEFAULT_SETTINGS, KEY_DEFINITIONS, MOUSE_SLOTS } from '../shared/defaults';
import { isBuiltinSkinId } from '../shared/characters';
import { inflateSync } from 'node:zlib';
import type { AppSettings, AssetTransform, KeyPose, Point, RigPatch, SkinRig } from '../shared/types';

export const ALLOWED_SLOTS = new Set<string>([
  ...CORE_SLOTS.map(s => s[0]), ...MOUSE_SLOTS.map(s => s[0]), ...KEY_DEFINITIONS.map(k => k.slot),
]);
export const ALLOWED_CODES = new Set(KEY_DEFINITIONS.map(k => k.code));
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function record(v: unknown): Record<string, unknown> {
  if (!isRecord(v)) throw new Error('설정 데이터 형식이 올바르지 않습니다.');
  return v;
}
export function numberIn(v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Error(`값은 ${min}~${max} 범위여야 합니다.`);
  return v;
}
export function validName(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > 64) throw new Error('이름은 1~64자로 입력해 주세요.');
  return v.trim();
}
export function validId(v: unknown): string {
  if (typeof v !== 'string' || (!isBuiltinSkinId(v) && !/^skin-[a-zA-Z0-9-]{1,64}$/.test(v))) throw new Error('스킨 ID가 올바르지 않습니다.');
  return v;
}
export function validSlot(v: unknown): string {
  if (typeof v !== 'string' || !ALLOWED_SLOTS.has(v)) throw new Error('등록할 이미지 항목이 올바르지 않습니다.');
  return v;
}
export function validTransform(raw: unknown): AssetTransform {
  const v = record(raw);
  return { offsetX: numberIn(v.offsetX ?? 0, -4096, 4096), offsetY: numberIn(v.offsetY ?? 0, -4096, 4096), scale: numberIn(v.scale ?? 1, 0.1, 4) };
}
export function settingsPatch(raw: unknown): Partial<AppSettings> {
  const v = record(raw), out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(v)) {
    if (!(key in DEFAULT_SETTINGS)) throw new Error('지원하지 않는 설정입니다.');
    const base = DEFAULT_SETTINGS[key as keyof AppSettings];
    if (typeof base === 'boolean') {
      if (typeof value !== 'boolean') throw new Error('켜기/끄기 값이 올바르지 않습니다.');
      out[key] = value;
    } else if (key === 'keyGroups') {
      const groups = ['letters','digits','basic','modifiers','symbols','navigation','function','numpad'];
      if (!Array.isArray(value) || value.some(x => typeof x !== 'string' || !groups.includes(x))) throw new Error('키 그룹이 올바르지 않습니다.');
      out[key] = [...new Set(value)];
    } else if (key === 'skinId') out[key] = validId(value);
    else if (key === 'trackingScreen') {
      if (value !== 'pet' && value !== 'all') throw new Error('추적 화면이 올바르지 않습니다.');
      out[key] = value;
    } else {
      const ranges: Record<string, [number, number]> = { scale:[25,250], shake:[0,100], trackingSensitivity:[0.1,3], eyeRange:[0,30], handRange:[0,2] };
      const range = ranges[key];
      if (!range) throw new Error('지원하지 않는 설정입니다.');
      out[key] = numberIn(value, ...range);
    }
  }
  return out as Partial<AppSettings>;
}
function point(v: unknown): Point {
  if (!Array.isArray(v) || v.length !== 2) throw new Error('기준점 좌표가 올바르지 않습니다.');
  return [numberIn(v[0], -4096, 8192), numberIn(v[1], -4096, 8192)];
}
export function validPose(raw: unknown): KeyPose {
  const v = record(raw);
  if (v.arm !== 'left' && v.arm !== 'right') throw new Error('팔 방향이 올바르지 않습니다.');
  const pose: KeyPose = { file: validSlot(v.file), arm: v.arm };
  if (v.shoulder !== undefined) pose.shoulder = point(v.shoulder);
  if (v.contact !== undefined) pose.contact = point(v.contact);
  if (v.key_polygon !== undefined) {
    if (!Array.isArray(v.key_polygon) || v.key_polygon.length > 8) throw new Error('키 영역이 올바르지 않습니다.');
    pose.key_polygon = v.key_polygon.map(point);
  }
  return pose;
}
export function rigPatch(raw: unknown): RigPatch {
  const v = record(raw), out: RigPatch = {};
  if (v.canvas !== undefined) {
    const c = record(v.canvas);
    out.canvas = { width: numberIn(c.width, 64, 4096), height: numberIn(c.height, 64, 4096) };
  }
  if (v.pivots !== undefined) {
    const ps = record(v.pivots); out.pivots = {};
    for (const [k, value] of Object.entries(ps)) {
      if (!['shoulder_left','shoulder_right','mouse_elbow','mouse_wrist'].includes(k)) throw new Error('지원하지 않는 관절입니다.');
      out.pivots[k as keyof SkinRig['pivots']] = point(value);
    }
  }
  if (v.eyes !== undefined) {
    if (!Array.isArray(v.eyes) || v.eyes.length !== 2) throw new Error('양쪽 눈 기준점이 필요합니다.');
    out.eyes = v.eyes.map(e => {
      const eye = record(e);
      if (eye.side !== 'left' && eye.side !== 'right') throw new Error('눈 방향이 올바르지 않습니다.');
      return { side: eye.side, center: point(eye.center) };
    });
    if (out.eyes[0].side === out.eyes[1].side) throw new Error('왼쪽·오른쪽 눈을 각각 지정해 주세요.');
  }
  if (v.mouse_arm_side !== undefined) {
    if (v.mouse_arm_side !== 'left' && v.mouse_arm_side !== 'right') throw new Error('마우스 팔이 올바르지 않습니다.');
    out.mouse_arm_side = v.mouse_arm_side;
  }
  if (v.arm_attachment !== undefined) {
    const attachment = record(v.arm_attachment);
    const shoulders = record(attachment.source_shoulders), contacts = record(attachment.idle_contacts);
    out.arm_attachment = {
      source_shoulders: { left: point(shoulders.left), right: point(shoulders.right) },
      idle_contacts: { left: point(contacts.left), right: point(contacts.right) },
    };
    if (attachment.source_mouse_joints !== undefined) {
      const joints = record(attachment.source_mouse_joints);
      out.arm_attachment.source_mouse_joints = { elbow: point(joints.elbow), wrist: point(joints.wrist) };
    }
  }
  if (v.keys !== undefined) {
    out.keys = {};
    for (const [code, value] of Object.entries(record(v.keys))) {
      if (!ALLOWED_CODES.has(code)) throw new Error('지원하지 않는 키입니다.');
      out.keys[code] = value === null ? null : validPose(value);
    }
  }
  return out;
}
export function mergeRig(base: SkinRig, patch: RigPatch): SkinRig {
  const next: SkinRig = { ...base, ...patch, pivots: { ...base.pivots, ...patch.pivots }, keys: { ...base.keys } };
  for (const [code, pose] of Object.entries(patch.keys ?? {})) {
    if (pose === null) delete next.keys[code]; else next.keys[code] = pose;
  }
  return next;
}
const CRC_TABLE = Uint32Array.from({length:256},(_,n)=>{
  let c=n;for(let i=0;i<8;i++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;
});
function crc32(bytes:Buffer):number {
  let crc=0xffffffff;for(const b of bytes)crc=CRC_TABLE[(crc^b)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;
}
export function validatePNG(data: Buffer): { width: number; height: number } {
  if (data.length < 33 || data.length > 8 * 1024 * 1024 || data.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' || data.toString('ascii',12,16) !== 'IHDR') throw new Error('8MB 이하의 PNG 이미지를 선택해 주세요.');
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
  if (width < 1 || height < 1 || width > 4096 || height > 4096) throw new Error('이미지 크기는 최대 4096×4096까지 지원합니다.');
  const depth=data[24],color=data[25],interlace=data[28];
  const validDepths:Record<number,number[]>={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
  if(!validDepths[color]?.includes(depth)||data[26]!==0||data[27]!==0||interlace>1)throw new Error('지원하지 않는 PNG 형식입니다.');
  const channels:Record<number,number>={0:1,2:3,3:1,4:2,6:4};
  const idat:Buffer[]=[];let offset=8,ended=false,hasPalette=false,header=false;
  while(offset+12<=data.length){
    const length=data.readUInt32BE(offset);
    if(length>data.length-offset-12)throw new Error('PNG 파일이 손상되었습니다.');
    const type=data.toString('ascii',offset+4,offset+8),chunk=data.subarray(offset+4,offset+8+length);
    if(!/^[A-Za-z]{4}$/.test(type)||crc32(chunk)!==data.readUInt32BE(offset+8+length))throw new Error('PNG 파일의 데이터가 손상되었습니다.');
    if(!header){if(type!=='IHDR'||length!==13)throw new Error('PNG 헤더가 올바르지 않습니다.');header=true;}
    else if(type==='IHDR')throw new Error('PNG 헤더가 중복되었습니다.');
    if(type==='PLTE'){if(length<3||length>768||length%3!==0)throw new Error('PNG 색상표가 올바르지 않습니다.');hasPalette=true;}
    if(type==='IDAT')idat.push(data.subarray(offset+8,offset+8+length));
    offset+=length+12;
    if(type==='IEND'){if(length!==0)throw new Error('PNG 끝부분이 올바르지 않습니다.');ended=true;break;}
  }
  if(!ended||offset!==data.length||!idat.length||(color===3&&!hasPalette))throw new Error('완전한 PNG 이미지 파일을 선택해 주세요.');
  const passes=interlace?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:[[0,0,1,1]];
  const rows=passes.flatMap(([x,y,dx,dy])=>{
    const w=Math.max(0,Math.ceil((width-x)/dx)),h=Math.max(0,Math.ceil((height-y)/dy));
    return w&&h?[{bytes:Math.ceil(w*channels[color]*depth/8)+1,count:h}]:[];
  });
  const expected=rows.reduce((sum,r)=>sum+r.bytes*r.count,0);
  let decoded:Buffer;
  try{decoded=inflateSync(Buffer.concat(idat),{maxOutputLength:expected+1});}catch{throw new Error('PNG 이미지 데이터를 읽을 수 없습니다.');}
  if(decoded.length!==expected)throw new Error('PNG 이미지 크기와 데이터가 일치하지 않습니다.');
  let scan=0;for(const row of rows)for(let n=0;n<row.count;n++){if(decoded[scan]>4)throw new Error('PNG 필터 데이터가 올바르지 않습니다.');scan+=row.bytes;}
  return { width, height };
}
