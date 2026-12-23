import test from 'node:test';
import assert from 'node:assert/strict';
import { InputService, parseNativeMessage } from '../src/main/input-service';
import type { InputEvent, InputStatus } from '../src/shared/types';

test('native protocol preserves physical key identity and only a boolean repeat flag', () => {
  assert.deepEqual(parseNativeMessage('{"type":"key","phase":"down","code":"KeyQ","repeat":true}'), { type: 'key', phase: 'down', code: 'KeyQ', repeat: true });
  assert.deepEqual(parseNativeMessage('{"type":"key","phase":"up","code":"NumpadEnter","repeat":"true","text":"must not escape"}'), { type: 'key', phase: 'up', code: 'NumpadEnter', repeat: false });
});

test('native protocol accepts passive mouse transitions, reset and Unicode status', () => {
  assert.deepEqual(parseNativeMessage('{"type":"button","phase":"up","button":"right"}'), { type: 'button', phase: 'up', button: 'right' });
  assert.deepEqual(parseNativeMessage('{"type":"wheel","direction":"down"}'), { type: 'wheel', direction: 'down' });
  assert.deepEqual(parseNativeMessage('{"type":"reset"}'), { type: 'reset' });
  assert.deepEqual(parseNativeMessage('{"type":"status","state":"permission-required","message":"입력 권한이 필요해요"}'), { type: 'status', state: 'permission-required', message: '입력 권한이 필요해요' });
});

test('native protocol rejects malformed, oversized and unsupported messages', () => {
  for (const value of [
    '', '{', 'null', '[]', '"string"', '42',
    '{"type":"key","phase":"press","code":"KeyQ"}',
    '{"type":"key","phase":"down","code":"q\\nprivate"}',
    '{"type":"key","phase":"down","code":""}',
    '{"type":"button","phase":"down","button":"back"}',
    '{"type":"wheel","direction":"left"}',
    '{"type":"status","state":"unknown"}',
    '{"type":"pointer","x":0,"y":0}',
    '{"type":"text","value":"private input"}',
    ' '.repeat(4097),
  ]) assert.equal(parseNativeMessage(value), null, value.slice(0, 90));
});

test('missing input helper fails gracefully, resets pose and retains a useful status', async () => {
  const events: InputEvent[] = [];
  const statuses: InputStatus[] = [];
  let service: InputService;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { service?.stop(); reject(new Error('InputService did not report a missing helper.')); }, 5000);
    service = new InputService({
      executablePath: '/definitely-missing-typebuddy-input-helper',
      onEvent: event => events.push(event),
      onStatus: status => {
        statuses.push(status);
        if (status.state === 'unavailable') {
          clearTimeout(timer);
          // Allow the child close event to reset any held pose.
          setTimeout(resolve, 20);
        }
      },
    });
    service.start();
  });
  assert.equal(statuses[0].state, 'starting');
  assert.equal(service!.status.state, 'unavailable');
  assert.match(service!.status.message, /입력 감지 모듈/);
  assert.ok(events.some(event => event.type === 'reset'));
  assert.ok(events.every(event => event.type === 'reset'));
  service!.stop();
});
