import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../src/shared/defaults';
import { activeKey, createInputState, mouseHandAsset, reduceInput, shakeTransform } from '../src/core/input';

const settings = { ...DEFAULT_SETTINGS, shake: 66 };

test('releasing the latest physical key restores the previous held key', () => {
  let input = createInputState();
  input = reduceInput(input, { type: 'key', phase: 'down', code: 'KeyQ' }, settings, 0);
  input = reduceInput(input, { type: 'key', phase: 'down', code: 'KeyW' }, settings, 10);
  assert.equal(activeKey(input, settings), 'KeyW');
  input = reduceInput(input, { type: 'key', phase: 'up', code: 'KeyW' }, settings, 20);
  assert.equal(activeKey(input, settings), 'KeyQ');
  input = reduceInput(input, { type: 'key', phase: 'up', code: 'KeyQ' }, settings, 30);
  assert.equal(activeKey(input, settings), null);
});

test('OS repeat neither alternates the hands nor steals priority nor restarts shake', () => {
  let input = createInputState();
  input = reduceInput(input, { type: 'key', phase: 'down', code: 'KeyQ' }, settings, 10);
  input = reduceInput(input, { type: 'key', phase: 'down', code: 'KeyW' }, settings, 20);
  input = reduceInput(input, { type: 'key', phase: 'down', code: 'KeyQ', repeat: true }, settings, 100);
  assert.equal(activeKey(input, settings), 'KeyW');
  assert.equal(input.shakeAt, 20);
});

test('disabled groups and paused input never create a new held pose', () => {
  let input = reduceInput(createInputState(), { type: 'key', phase: 'down', code: 'Digit1' }, settings, 0);
  assert.equal(activeKey(input, settings), null);
  input = reduceInput(input, { type: 'key', phase: 'down', code: 'KeyQ' }, { ...settings, paused: true }, 1);
  assert.equal(activeKey(input, settings), null);
});

test('reset releases buttons and keys without moving the tracking target', () => {
  let input = createInputState([0.4, -0.2]);
  input = reduceInput(input, { type: 'key', phase: 'down', code: 'KeyQ' }, settings, 10);
  input = reduceInput(input, { type: 'button', phase: 'down', button: 'left' }, settings, 20);
  input = reduceInput(input, { type: 'reset' }, settings, 30);
  assert.deepEqual(input.pressed, []);
  assert.deepEqual(input.buttons, []);
  assert.deepEqual(input.pointer, [0.4, -0.2]);
});

test('mouse button hold, overlap and wheel timeout select the appropriate hand asset', () => {
  let input = reduceInput(createInputState(), { type: 'button', phase: 'down', button: 'left' }, settings, 0);
  input = reduceInput(input, { type: 'button', phase: 'down', button: 'right' }, settings, 10);
  assert.equal(mouseHandAsset(input, settings, 20), 'mouse_right_down.png');
  input = reduceInput(input, { type: 'button', phase: 'up', button: 'right' }, settings, 20);
  assert.equal(mouseHandAsset(input, settings, 20), 'mouse_left_down.png');
  input = reduceInput(input, { type: 'button', phase: 'up', button: 'left' }, settings, 30);
  input = reduceInput(input, { type: 'wheel', direction: 'up' }, settings, 40);
  assert.equal(mouseHandAsset(input, settings, 50), 'mouse_wheel_up.png');
  assert.equal(mouseHandAsset(input, settings, 200), 'mouse_hand.png');
});

test('pointer movement is bounded and never triggers shake; repeated clicks replace a single shake', () => {
  let input = reduceInput(createInputState(), { type: 'pointer', x: Infinity, y: -5 }, settings, 0);
  assert.deepEqual(input.pointer, [0, -1]);
  assert.equal(input.shakeAt, null);
  input = reduceInput(input, { type: 'button', phase: 'down', button: 'left' }, settings, 10);
  input = reduceInput(input, { type: 'button', phase: 'up', button: 'left' }, settings, 20);
  input = reduceInput(input, { type: 'button', phase: 'down', button: 'left' }, settings, 30);
  assert.equal(input.shakeAt, 30);
  assert.equal(shakeTransform(input, settings, 1000).active, false);
});
