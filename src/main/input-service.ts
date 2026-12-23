import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { ActionResult, InputEvent, InputStatus } from '../shared/types';

type NativeMessage = InputEvent | { type: 'status'; state: 'ready' | 'permission-required' | 'error'; message?: string };
const phases = new Set(['down', 'up']);
const buttons = new Set(['left', 'right', 'middle']);

/** Narrow validation boundary between the native helper and Electron. */
export function parseNativeMessage(line: string): NativeMessage | null {
  if (!line || line.length > 4096) return null;
  let v: Record<string, unknown>;
  try { v = JSON.parse(line); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (v.type === 'reset') return { type: 'reset' };
  if (v.type === 'key' && typeof v.phase === 'string' && phases.has(v.phase) && typeof v.code === 'string' && /^[A-Za-z][A-Za-z0-9]{0,31}$/.test(v.code)) {
    return { type: 'key', phase: v.phase as 'down' | 'up', code: v.code, repeat: v.repeat === true };
  }
  if (v.type === 'button' && typeof v.phase === 'string' && phases.has(v.phase) && typeof v.button === 'string' && buttons.has(v.button)) {
    return { type: 'button', phase: v.phase as 'down' | 'up', button: v.button as 'left' | 'right' | 'middle' };
  }
  if (v.type === 'wheel' && (v.direction === 'up' || v.direction === 'down')) return { type: 'wheel', direction: v.direction };
  if (v.type === 'status' && (v.state === 'ready' || v.state === 'permission-required' || v.state === 'error')) {
    return { type: 'status', state: v.state, message: typeof v.message === 'string' ? v.message.slice(0, 500) : undefined };
  }
  return null;
}

export interface InputServiceOptions {
  executablePath: string;
  onEvent: (event: InputEvent) => void;
  onStatus: (status: InputStatus) => void;
}

export class InputService {
  private child: ChildProcessWithoutNullStreams | null = null;
  private options: InputServiceOptions;
  private currentStatus: InputStatus = { state: 'unavailable', message: '입력 감지를 준비하고 있어요.' };
  private generation = 0;
  private watchdog: ReturnType<typeof setTimeout> | null = null;

  constructor(options: InputServiceOptions) { this.options = options; }
  get status(): InputStatus { return { ...this.currentStatus }; }

  private setStatus(status: InputStatus): void {
    this.currentStatus = status;
    this.options.onStatus(this.status);
  }

  start(requestPermission = false): void {
    if (this.child) return;
    const generation = ++this.generation;
    this.setStatus({ state: 'starting', message: '키보드·마우스 입력 감지를 시작하고 있어요.' });
    const child = spawn(this.options.executablePath, requestPermission ? ['--request-permission'] : [], {
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    this.child = child;
    let buffer = '';
    let stderr = '';
    const isCurrent = () => generation === this.generation;
    this.watchdog = setTimeout(() => {
      if (!isCurrent() || this.currentStatus.state !== 'starting') return;
      this.setStatus({ state: 'error', message: '입력 감지 연결이 지연되고 있어요. 권한 상태를 확인하고 다시 연결해주세요.' });
    }, 12_000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (!isCurrent()) return;
      buffer += chunk;
      if (buffer.length > 65_536) {
        buffer = '';
        this.setStatus({ state: 'error', message: '입력 감지 응답 형식이 올바르지 않습니다.' });
        return;
      }
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        const message = parseNativeMessage(line);
        if (!message) continue;
        if (message.type === 'status') {
          if (this.watchdog) clearTimeout(this.watchdog);
          this.watchdog = null;
          this.setStatus({ state: message.state, message: message.message || (message.state === 'ready' ? '키보드와 마우스 입력을 감지하고 있어요.' : '입력 모니터링 권한을 확인해주세요.') });
          if (message.state !== 'ready') this.options.onEvent({ type: 'reset' });
        } else this.options.onEvent(message);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-1024); });
    child.on('error', error => {
      if (!isCurrent()) return;
      this.setStatus({ state: 'unavailable', message: `입력 감지 모듈을 실행하지 못했습니다. ${error.message}` });
    });
    child.on('close', () => {
      if (!isCurrent()) return;
      if (this.watchdog) clearTimeout(this.watchdog);
      this.watchdog = null;
      this.child = null;
      this.options.onEvent({ type: 'reset' });
      if (this.currentStatus.state === 'ready' || this.currentStatus.state === 'starting') {
        this.setStatus({ state: 'error', message: '입력 감지 연결이 종료되었습니다. 설정에서 다시 연결해주세요.' + (stderr ? ' 입력 모듈 실행 환경을 확인해주세요.' : '') });
      }
    });
  }

  stop(): void {
    ++this.generation;
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
    const child = this.child;
    this.child = null;
    child?.kill();
    this.options.onEvent({ type: 'reset' });
  }

  retry(): void { this.stop(); this.start(); }

  async requestPermission(): Promise<ActionResult> {
    this.stop();
    this.start(true);
    return { ok: true, message: '입력 모니터링 권한 요청을 보냈습니다. 시스템 설정에서 허용한 뒤 다시 연결해주세요.' };
  }
}
