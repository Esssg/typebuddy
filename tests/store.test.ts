import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppStore } from '../src/main/store';
import { validatePNG } from '../src/main/validation';
import { DEFAULT_SETTINGS } from '../src/shared/defaults';
import { BUILTIN_CHARACTERS } from '../src/shared/characters';
import type { AppSettings } from '../src/shared/types';

const bundled = path.resolve('parts_image');
async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'typebuddy-store-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new AppStore(root, bundled);
  await store.init();
  return { root, store };
}
async function packageWithBase() {
  return {
    format: 'typebuddy-skin', version: 1, name: '공유 친구', rig: {},
    assets: { 'base.png': { file: 'base.png', offsetX: 0, offsetY: 0, scale: 1, data: (await fs.readFile(path.join(bundled, 'base.png'))).toString('base64') } },
  };
}
function encode(value: unknown) { return Buffer.from(JSON.stringify(value)); }

test('store boots from provided assets and does not expose mutable rig state', async t => {
  const { store } = await fixture(t);
  assert.deepEqual(store.settings, DEFAULT_SETTINGS);
  assert.equal(store.current().builtin, true);
  assert.equal(Object.keys(store.current().assets).length, 36);
  assert.equal(Object.keys(store.current().rig.keys).length, 26);
  assert.equal(store.current().rig.keys.KeyQ.file, 'key_q.png');
  assert.equal(store.current().rig.keys.KeyQ.arm, 'right');
  assert.equal(store.current().rig.mouse_arm_side, 'left');
  const snapshot = store.current();
  snapshot.rig.pivots.shoulder_left[0] = -100;
  snapshot.rig.keys.KeyQ.arm = 'left';
  assert.deepEqual(store.current().rig.pivots.shoulder_left, [340, 565]);
  assert.equal(store.current().rig.keys.KeyQ.arm, 'right');
});

test('editing the bundled skin creates an independent, persistent custom copy', async t => {
  const { root, store } = await fixture(t);
  const bundledFile = path.join(bundled, 'base.png');
  const original = await fs.readFile(bundledFile);
  await store.patchAsset('base.png', { offsetX: 18, offsetY: -7, scale: 1.1 });
  const custom = store.current();
  assert.notEqual(custom.id, 'default');
  assert.equal(custom.builtin, false);
  assert.deepEqual({ offsetX: custom.assets['base.png'].offsetX, offsetY: custom.assets['base.png'].offsetY, scale: custom.assets['base.png'].scale }, { offsetX: 18, offsetY: -7, scale: 1.1 });
  const customFile = store.resolveAsset(custom.id, 'base.png')!;
  assert.ok(customFile.startsWith(path.join(root, 'skins', custom.id) + path.sep));
  assert.notEqual(customFile, bundledFile);
  assert.deepEqual(await fs.readFile(customFile), original);
  assert.deepEqual(await fs.readFile(bundledFile), original);
  await store.updateSettings({ skinId: 'default' });
  assert.equal(store.current().assets['base.png'].offsetX, 0);
  await store.updateSettings({ skinId: custom.id });
  const restarted = new AppStore(root, bundled);
  await restarted.init();
  assert.equal(restarted.current().id, custom.id);
  assert.equal(restarted.current().assets['base.png'].offsetX, 18);
});

test('invalid edits reject before automatically cloning the default skin', async t => {
  const { store } = await fixture(t);
  await assert.rejects(store.renameSkin('   '));
  assert.equal(store.current().id, 'default', 'invalid rename must not switch to an auto-created skin');
  await assert.rejects(store.patchAsset('base.png', { scale: 0 }));
  assert.equal(store.current().id, 'default', 'invalid transform must not switch skins');
  await assert.rejects(store.patchAsset('key_f1.png', { offsetX: 1 }));
  assert.equal(store.current().id, 'default', 'editing a missing asset must not clone');
  assert.equal(store.list().length, BUILTIN_CHARACTERS.length);
});

test('serial settings writes preserve separate updates, survive failures and persist after restart', async t => {
  const { root, store } = await fixture(t);
  await Promise.all([
    store.updateSettings({ scale: 120 }),
    store.updateSettings({ shake: 33 }),
    store.updateSettings({ eyesEnabled: false }),
    store.updateSettings({ keyGroups: ['letters', 'digits', 'letters'] }),
  ]);
  assert.equal(store.settings.scale, 120);
  assert.equal(store.settings.shake, 33);
  assert.equal(store.settings.eyesEnabled, false);
  assert.deepEqual(store.settings.keyGroups, ['letters', 'digits']);
  const queued = [store.updateSettings({ scale: 135 }), store.updateSettings({ scale: -1 }), store.updateSettings({ handRange: 1.4 })];
  const results = await Promise.allSettled(queued);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected', 'fulfilled']);
  await store.savePosition({ x: 72, y: -15 });
  const restarted = new AppStore(root, bundled);
  await restarted.init();
  assert.equal(restarted.settings.scale, 135);
  assert.equal(restarted.settings.shake, 33);
  assert.equal(restarted.settings.handRange, 1.4);
  assert.equal(restarted.settings.eyesEnabled, false);
  assert.deepEqual(restarted.position, { x: 72, y: -15 });
  assert.equal((await fs.readdir(root)).some(name => name.endsWith('.tmp')), false);
});

test('invalid settings and unknown skin IDs leave memory and disk unchanged', async t => {
  const { root, store } = await fixture(t);
  await store.updateSettings({ scale: 90 });
  const diskBefore = await fs.readFile(path.join(root, 'settings.json'), 'utf8');
  const stateBefore = structuredClone(store.settings);
  for (const patch of [
    { scale: 24 }, { scale: Infinity }, { shake: NaN },
    { positionLocked: 'true' }, { keyGroups: ['invalid'] },
    { trackingScreen: 'remote' }, { skinId: '../outside' },
    { skinId: 'skin-missing' }, { unknownSetting: true },
  ]) await assert.rejects(store.updateSettings(patch as Partial<AppSettings>));
  assert.deepEqual(store.settings, stateBefore);
  assert.equal(await fs.readFile(path.join(root, 'settings.json'), 'utf8'), diskBefore);
});

test('asset import validates an entire batch before changing the active skin', async t => {
  const { store } = await fixture(t);
  const original = await fs.readFile(path.join(bundled, 'key_q.png'));
  await assert.rejects(store.setAssets({ 'key_q.png': original, 'key_w.png': Buffer.from('not an image') }));
  await assert.rejects(store.setAsset('../escape.png', original));
  await assert.rejects(store.clearAsset('base.png'));
  assert.equal(store.current().id, 'default');
  assert.equal(store.list().length, BUILTIN_CHARACTERS.length);
  await store.setAssets({ 'key_q.png': original, 'key_f1.png': original });
  assert.equal(store.current().rig.keys.F1.file, 'key_f1.png');
  assert.ok(store.current().assets['key_f1.png']);
  const previousURL = store.current().assets['key_q.png'].url;
  const otherURL = store.current().assets['key_f1.png'].url;
  await store.patchAsset('key_q.png', { offsetX: 9 });
  assert.equal(store.current().assets['key_q.png'].offsetX, 9);
  assert.equal(store.current().assets['key_q.png'].url, previousURL, 'alignment edits reuse decoded image bytes');
  await store.setAsset('key_q.png', original);
  assert.notEqual(store.current().assets['key_q.png'].url, previousURL, 'replacing an image invalidates its cached source');
  assert.equal(store.current().assets['key_f1.png'].url, otherURL, 'other image sources remain cached');
});

test('skin export/import round-trip preserves image bytes, poses and transforms after restart', async t => {
  const source = await fixture(t);
  await source.store.duplicateSkin('나의 공유 스킨');
  await source.store.patchAsset('key_q.png', { offsetX: -3, offsetY: 4, scale: 0.95 });
  await source.store.patchRig({ pivots: { mouse_elbow: [350, 645] }, keys: { KeyQ: { file: 'key_q.png', arm: 'left', contact: [639, 722] } } });
  await source.store.updateSettings({ scale: 175 });
  const bytes = await source.store.exportPackage();
  const sourceSkin = source.store.current();
  const target = await fixture(t);
  await target.store.importPackage(bytes);
  const restarted = new AppStore(target.root, bundled);
  await restarted.init();
  const imported = restarted.current();
  assert.notEqual(imported.id, sourceSkin.id);
  assert.equal(imported.name, sourceSkin.name);
  assert.equal(imported.builtin, false);
  assert.deepEqual(imported.rig, sourceSkin.rig);
  assert.deepEqual(Object.keys(imported.assets).sort(), Object.keys(sourceSkin.assets).sort());
  assert.equal(imported.assets['key_q.png'].offsetX, -3);
  assert.equal(imported.assets['key_q.png'].offsetY, 4);
  assert.equal(imported.assets['key_q.png'].scale, 0.95);
  assert.equal(restarted.settings.scale, DEFAULT_SETTINGS.scale, 'skin sharing must not replace unrelated application settings');
  for (const slot of Object.keys(imported.assets)) {
    assert.deepEqual(await fs.readFile(restarted.resolveAsset(imported.id, slot)!), await fs.readFile(source.store.resolveAsset(sourceSkin.id, slot)!));
  }
});

test('new skin starts empty and remains selected with its rig after restart', async t => {
  const { root, store } = await fixture(t);
  const originalRig = store.current().rig;
  await store.createSkin('새 친구');
  const draft = store.current();
  assert.notEqual(draft.id, 'default');
  assert.equal(draft.name, '새 친구');
  assert.equal(draft.builtin, false);
  assert.deepEqual(draft.assets, {}, 'new skin must not copy the bundled images');
  assert.deepEqual(draft.rig, originalRig, 'a new skin retains editable starting coordinates');
  assert.equal(store.list().length, BUILTIN_CHARACTERS.length + 1);

  const restarted = new AppStore(root, bundled);
  await restarted.init();
  assert.equal(restarted.current().id, draft.id);
  assert.equal(restarted.current().name, draft.name);
  assert.deepEqual(restarted.current().assets, {});
  assert.deepEqual(restarted.current().rig, originalRig);
  await restarted.updateSettings({ skinId: 'default' });
  assert.equal(Object.keys(restarted.current().assets).length, 36, 'starting a draft must preserve the bundled skin');
});

test('empty skin cannot be shared until a valid body image is registered', async t => {
  const { root, store } = await fixture(t);
  await store.createSkin('제작 중');
  const draftId = store.current().id;
  await assert.rejects(store.exportPackage(), /몸 이미지/);
  assert.equal(store.current().id, draftId);
  assert.deepEqual(store.current().assets, {});

  const restarted = new AppStore(root, bundled);
  await restarted.init();
  await assert.rejects(restarted.exportPackage(), /몸 이미지/);
  const base = await fs.readFile(path.join(bundled, 'base.png'));
  await restarted.setAsset('base.png', base);
  const shared = JSON.parse((await restarted.exportPackage()).toString('utf8'));
  assert.equal(shared.format, 'typebuddy-skin');
  assert.equal(shared.name, '제작 중');
  assert.deepEqual(Object.keys(shared.assets), ['base.png']);
  assert.deepEqual(Buffer.from(shared.assets['base.png'].data, 'base64'), base);
  assert.equal(restarted.current().id, draftId, 'uploading the first image must continue editing the same draft');
});

test('package import rejects traversal slots, malformed base64 and absent base without partial skins', async t => {
  const { root, store } = await fixture(t);
  const base = await packageWithBase();
  const invalidCases = [
    { ...base, format: 'other-format' },
    { ...base, version: 99 },
    { ...base, assets: {} },
    { ...base, assets: { '../escape.png': base.assets['base.png'] } },
    { ...base, assets: { 'base.png': { ...base.assets['base.png'], data: 'data:image/png;base64,AAAA' } } },
    { ...base, assets: { 'base.png': { ...base.assets['base.png'], data: base.assets['base.png'].data + '$' } } },
    { ...base, assets: { 'base.png': { ...base.assets['base.png'], scale: 0 } } },
    { ...base, rig: { pivots: { mouse_elbow: [Infinity, 200] } } },
  ];
  for (const value of invalidCases) await assert.rejects(store.importPackage(encode(value)));
  assert.equal(store.current().id, 'default');
  assert.deepEqual(await fs.readdir(path.join(root, 'skins')), []);
  assert.equal(store.list().length, BUILTIN_CHARACTERS.length);
});

test('untrusted package file paths are ignored in favor of app-owned whitelist filenames', async t => {
  const { root, store } = await fixture(t);
  const data = await packageWithBase();
  data.assets['base.png'].file = '../../outside.png';
  await store.importPackage(encode(data));
  const current = store.current();
  assert.equal(store.resolveAsset(current.id, 'base.png'), path.join(root, 'skins', current.id, 'base.png'));
  assert.equal(store.resolveAsset('../../outside', 'base.png'), undefined);
  assert.equal(store.resolveAsset(current.id, '../base.png'), undefined);
  assert.equal(store.resolveAsset(current.id, '%2e%2e%2fbase.png'), undefined);
  assert.equal(store.resolveAsset('skin-missing', 'base.png'), undefined);
  await assert.rejects(fs.access(path.join(root, 'outside.png')));
});

test('oversized image/package imports reject before creating a custom skin', async t => {
  const { root, store } = await fixture(t);
  await assert.rejects(store.setAsset('base.png', Buffer.alloc(8 * 1024 * 1024 + 1)), /PNG|8MB/);
  await assert.rejects(store.importPackage(Buffer.alloc(64 * 1024 * 1024 + 1)), /64MB/);
  assert.equal(store.current().id, 'default');
  assert.deepEqual(await fs.readdir(path.join(root, 'skins')), []);
});

test('damaged PNG payloads cannot be accepted just because the IHDR header exists', async () => {
  const original = await fs.readFile(path.join(bundled, 'base.png'));
  assert.deepEqual(validatePNG(original), { width: 1024, height: 1024 });
  assert.throws(() => validatePNG(original.subarray(0, 33)), /PNG|이미지|손상/);
  const damaged = Buffer.from(original);
  const idat = damaged.indexOf(Buffer.from('IDAT'));
  assert.ok(idat > 0);
  damaged[idat + 4] ^= 1;
  assert.throws(() => validatePNG(damaged), /PNG|이미지|손상/);
});

test('malformed persisted skin paths/settings do not prevent the bundled pet from loading', async t => {
  const { root } = await fixture(t);
  const invalidId = 'skin-path-test';
  const folder = path.join(root, 'skins', invalidId);
  await fs.mkdir(folder);
  const base = await packageWithBase();
  await fs.writeFile(path.join(root, 'outside.png'), Buffer.from(base.assets['base.png'].data, 'base64'));
  await fs.writeFile(path.join(folder, 'skin.json'), JSON.stringify({ version: 1, id: invalidId, name: '잘못된 경로', rig: {}, assets: { 'base.png': { file: '../../outside.png', offsetX: 0, offsetY: 0, scale: 1 } } }));
  await fs.writeFile(path.join(root, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, skinId: invalidId, scale: -500 }));
  const recovered = new AppStore(root, bundled);
  await recovered.init();
  assert.equal(recovered.current().id, 'default');
  assert.equal(recovered.list().length, BUILTIN_CHARACTERS.length);
  assert.equal(recovered.settings.scale, DEFAULT_SETTINGS.scale);
});

test('checklist follows enabled key groups and marks registered optional images', async t => {
  const { store } = await fixture(t);
  assert.match(store.checklist(), /\[등록됨\] key_q\.png/);
  assert.doesNotMatch(store.checklist(), /key_digit_1\.png/);
  await store.updateSettings({ keyGroups: ['letters', 'digits'] });
  assert.match(store.checklist(), /\[미등록\] key_digit_1\.png/);
  assert.match(store.checklist(), /\[등록됨\] mouse_left_down\.png/);
});

test('all five bundled characters use their own complete images, key mapping and eye coordinates', async t => {
  const { store } = await fixture(t);
  assert.deepEqual(store.list().map(({ id, name, builtin }) => ({ id, name, builtin })), BUILTIN_CHARACTERS.map(({ id, name }) => ({ id, name, builtin: true })));
  const bodies = new Set<string>();
  for (const character of BUILTIN_CHARACTERS) {
    await store.updateSettings({ skinId: character.id });
    const skin = store.current();
    const directory = character.directory ? path.resolve('characters', character.directory) : bundled;
    const rig = JSON.parse(await fs.readFile(path.join(directory, 'rig.json'), 'utf8'));
    assert.equal(skin.name, character.name);
    assert.equal(skin.builtin, true);
    assert.equal(Object.keys(skin.assets).length, 36);
    assert.equal(Object.keys(skin.rig.keys).length, 26);
    assert.deepEqual(skin.rig.eyes, rig.eyes.map(({ side, center }: { side: string; center: number[] }) => ({ side, center })));
    for (const [slot, asset] of Object.entries(skin.assets)) {
      const file = store.resolveAsset(character.id, slot)!;
      assert.equal(file, path.join(directory, slot));
      assert.deepEqual(validatePNG(await fs.readFile(file)), { width: 1024, height: 1024 });
      assert.equal(asset.url.startsWith(`typebuddy-asset://skin/${character.id}/`), true);
    }
    bodies.add((await fs.readFile(store.resolveAsset(character.id, 'base.png')!)).toString('base64'));
    assert.equal(skin.rig.keys.KeyQ.arm, 'right');
    assert.equal(skin.rig.keys.KeyK.arm, 'left');
  }
  assert.equal(bodies.size, 5, 'each character must have its own artwork');
});

test('a bundled character selection survives restart and preserves other settings and position', async t => {
  const { root, store } = await fixture(t);
  await store.updateSettings({ scale: 75, shake: 33, positionLocked: true });
  await store.savePosition({ x: 91, y: -8 });
  for (const character of BUILTIN_CHARACTERS) {
    await store.updateSettings({ skinId: character.id });
    const restarted = new AppStore(root, bundled);
    await restarted.init();
    assert.equal(restarted.current().id, character.id);
    assert.equal(restarted.current().name, character.name);
    assert.equal(restarted.settings.scale, 75);
    assert.equal(restarted.settings.shake, 33);
    assert.equal(restarted.settings.positionLocked, true);
    assert.deepEqual(restarted.position, { x: 91, y: -8 });
  }
});

test('editing any bundled character creates a custom copy and keeps every original unchanged', async t => {
  const { root, store } = await fixture(t);
  for (const character of BUILTIN_CHARACTERS) {
    await store.updateSettings({ skinId: character.id });
    const source = store.resolveAsset(character.id, 'base.png')!;
    const original = await fs.readFile(source);
    const originalEyes = store.current().rig.eyes;
    await store.patchAsset('base.png', { offsetX: 13 });
    const copy = store.current();
    assert.equal(copy.builtin, false);
    assert.equal(copy.name, `${character.name} 사본`);
    assert.equal(copy.assets['base.png'].offsetX, 13);
    assert.deepEqual(copy.rig.eyes, originalEyes);
    assert.deepEqual(await fs.readFile(store.resolveAsset(copy.id, 'base.png')!), original);
    await store.updateSettings({ skinId: character.id });
    assert.equal(store.current().assets['base.png'].offsetX, 0);
    assert.deepEqual(await fs.readFile(source), original);
  }
  const restarted = new AppStore(root, bundled);
  await restarted.init();
  assert.equal(restarted.list().filter(s => !s.builtin).length, 5);
  assert.equal(restarted.list().filter(s => s.builtin).length, 5);
});

test('user folders cannot shadow bundled character IDs or resolve arbitrary paths', async t => {
  const { root, store } = await fixture(t);
  for (const character of BUILTIN_CHARACTERS) {
    const directory = path.join(root, 'skins', character.id);
    await fs.mkdir(directory);
    await fs.writeFile(path.join(directory, 'skin.json'), JSON.stringify({ version: 1, name: '위장 스킨', rig: {}, assets: {} }));
  }
  const restarted = new AppStore(root, bundled);
  await restarted.init();
  assert.deepEqual(restarted.list(), store.list());
  for (const id of ['builtin-unknown', 'builtin-../usagi', '../characters/usagi']) {
    await assert.rejects(restarted.updateSettings({ skinId: id }));
    assert.equal(restarted.resolveAsset(id, 'base.png'), undefined);
  }
});
