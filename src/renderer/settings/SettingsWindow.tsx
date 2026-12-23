import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import type { ActionResult, AppSettings, AppState, AssetTransform, KeyGroup, Point, RigPatch } from '../../shared/types';
import { CORE_SLOTS, KEY_DEFINITIONS, KEY_GROUPS, MOUSE_SLOTS } from '../../shared/defaults';
import { PetCanvas, type PetCanvasHandle } from '../components/PetCanvas';
import { Icon, type IconName } from '../components/Icons';
import './settings.css';

type Tab = 'basic' | 'input' | 'images' | 'about';
type ImageTab = 'core' | 'keyboard' | 'mouse';
type NamingKind = 'new' | 'duplicate' | 'rename';
const NAV: { id: Tab; label: string; description: string; icon: IconName }[] = [
  { id: 'basic', label: '기본', description: '크기와 창 동작을 내 작업 공간에 맞춰보세요.', icon: 'sliders' },
  { id: 'input', label: '입력·움직임', description: '키보드와 마우스에 반응하는 방식을 정해보세요.', icon: 'keyboard' },
  { id: 'images', label: '이미지', description: '한 장씩 연결해서 나만의 친구를 만들어보세요.', icon: 'image' },
  { id: 'about', label: '정보·권한', description: '연결 상태와 앱 정보를 확인하세요.', icon: 'info' },
];
const STATUS_LABELS: Record<AppState['inputStatus']['state'], string> = { starting: '입력 연결 중', ready: '입력 연결됨', 'permission-required': '입력 권한 필요', unavailable: '입력 연결 확인', error: '입력 연결 오류' };

function Button({ children, icon, kind = 'secondary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; kind?: 'primary' | 'secondary' | 'quiet' | 'danger' }) {
  return <button type="button" className={`tb-button tb-button-${kind} ${className}`} {...props}>{icon && <Icon name={icon} size={16}/>}<span>{children}</span></button>;
}

function Toggle({ checked, onChange, label, description, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; label: string; description?: ReactNode; disabled?: boolean }) {
  return <label className={`tb-toggle-row ${disabled ? 'is-disabled' : ''}`}><span className="tb-toggle-copy"><span className="tb-row-label">{label}</span>{description && <span className="tb-row-description">{description}</span>}</span><span className="tb-switch"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} disabled={disabled}/><span className="tb-switch-track"/></span></label>;
}

function Card({ title, subtitle, icon, children, action, className = '' }: { title: string; subtitle?: string; icon?: IconName; children: ReactNode; action?: ReactNode; className?: string }) {
  return <section className={`tb-card ${className}`}><div className="tb-card-heading"><div>{icon && <span className="tb-heading-icon"><Icon name={icon} size={17}/></span>}<h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}

function Range({ label, value, min, max, step = 1, unit = '', onChange, disabled = false, description }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (n: number) => void; disabled?: boolean; description?: string }) {
  return <label className={`tb-range-field ${disabled ? 'is-disabled' : ''}`}><span className="tb-range-heading"><span>{label}</span><output>{Number.isInteger(value) ? value : Number(value.toFixed(2))}{unit}</output></span><input type="range" aria-label={label} min={min} max={max} step={step} value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))} style={{ '--range-progress': `${(value - min) / (max - min) * 100}%` } as CSSProperties}/>{description && <small>{description}</small>}</label>;
}

function NumericField({ label, value, onChange, step = 1, min, max }: { label: string; value: number; onChange: (value: number) => void; step?: number; min?: number; max?: number }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(Number(value.toFixed(2)))), [value]);
  const commit = () => {
    const next = Number(draft);
    if (draft.trim() && Number.isFinite(next)) onChange(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, next)));
    else setDraft(String(value));
  };
  return <label className="tb-number"><span>{label}</span><input type="number" value={draft} min={min} max={max} step={step} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { commit(); e.currentTarget.blur(); } }}/></label>;
}

export default function SettingsWindow() {
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<Tab>('basic');
  const [imageTab, setImageTab] = useState<ImageTab>('core');
  const [selectedSlot, setSelectedSlot] = useState('base.png');
  const [captureKey, setCaptureKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const [naming, setNaming] = useState<{ kind: NamingKind; value: string } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; detail: string; action: () => Promise<unknown> } | null>(null);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const previewRef = useRef<PetCanvasHandle>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const actionCountRef = useRef(0);
  const latestRevisionRef = useRef(-1);
  const settingsVersionRef = useRef(0);
  const pendingSettingsRef = useRef<Record<string, { value: unknown; version: number }>>({});
  const settingsQueueRef = useRef<Partial<AppSettings>>({});
  const settingsWritingRef = useRef(false);
  const modalOpen = Boolean(naming || confirm);

  // A native status broadcast may arrive while a slider write is still pending.
  // Preserve the latest local value until its matching request is acknowledged.
  const acceptState = useCallback((value: AppState) => {
    const revision = (value as AppState & { revision?: number }).revision;
    if (typeof revision === 'number') {
      if (revision < latestRevisionRef.current) return;
      latestRevisionRef.current = revision;
    }
    const pending = Object.fromEntries(Object.entries(pendingSettingsRef.current).map(([key, entry]) => [key, entry.value])) as Partial<AppSettings>;
    if (mountedRef.current) setState({ ...value, settings: { ...value.settings, ...pending } });
  }, []);

  useEffect(() => {
    let alive = true;
    mountedRef.current = true;
    window.typebuddy.getState().then(value => { if (alive) acceptState(value); }).catch(error => { if (alive) setLoadError(String(error?.message ?? error)); });
    const off = window.typebuddy.onState(value => { if (alive) acceptState(value); });
    return () => { alive = false; mountedRef.current = false; off(); };
  }, [acceptState]);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('.tb-modal');
    const getFocusable = () => [...(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])];
    const timer = setTimeout(() => getFocusable()[0]?.focus(), 0);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setNaming(null); setConfirm(null); }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { clearTimeout(timer); document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, [modalOpen]);

  const notify = useCallback((text: string, error = false) => {
    if (!mountedRef.current) return;
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, error });
    toastTimer.current = setTimeout(() => setToast(null), error ? 7000 : 3800);
  }, []);

  const perform = useCallback(async (action: () => Promise<unknown>, message?: string) => {
    actionCountRef.current++;
    setBusy(true);
    try {
      const result = await action();
      if (result && typeof result === 'object' && 'ok' in result) {
        const outcome = result as ActionResult;
        if (outcome.cancelled) return;
        if (!outcome.ok) { notify(outcome.message || '작업을 완료하지 못했습니다.', true); return; }
        // Import/image actions return ActionResult instead of AppState.
        // Refresh after success as well as listening to the native broadcast.
        try { acceptState(await window.typebuddy.getState()); } catch { /* The onState subscription remains active. */ }
        if (outcome.message || message) notify(outcome.message || message || '저장했습니다.');
      } else {
        if (result && typeof result === 'object' && 'settings' in result) acceptState(result as AppState);
        if (message) notify(message);
      }
    } catch (error) { notify(error instanceof Error ? error.message : String(error), true); }
    finally { actionCountRef.current--; if (mountedRef.current) setBusy(actionCountRef.current > 0); }
  }, [notify, acceptState]);

  const flushSettings = useCallback(async () => {
    if (settingsWritingRef.current) return;
    settingsWritingRef.current = true;
    while (Object.keys(settingsQueueRef.current).length) {
      const patch = settingsQueueRef.current;
      settingsQueueRef.current = {};
      const versions = Object.fromEntries(Object.keys(patch).map(key => [key, pendingSettingsRef.current[key]?.version]));
      const acknowledge = () => {
        for (const [key, version] of Object.entries(versions)) {
          if (pendingSettingsRef.current[key]?.version === version) delete pendingSettingsRef.current[key];
        }
      };
      try {
        const next = await window.typebuddy.updateSettings(patch);
        acknowledge();
        acceptState(next);
      } catch (error) {
        acknowledge();
        notify(error instanceof Error ? error.message : String(error), true);
        try { acceptState(await window.typebuddy.getState()); } catch { /* A later status broadcast can still recover the state. */ }
      }
    }
    settingsWritingRef.current = false;
    if (mountedRef.current) setSaving(false);
  }, [notify, acceptState]);

  const update = useCallback((patch: Partial<AppSettings>) => {
    const version = ++settingsVersionRef.current;
    for (const [key, value] of Object.entries(patch)) pendingSettingsRef.current[key] = { value, version };
    settingsQueueRef.current = { ...settingsQueueRef.current, ...patch };
    setState(prev => prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev);
    setSaving(true);
    void flushSettings();
  }, [flushSettings]);

  const selectedKey = KEY_DEFINITIONS.find(key => key.slot === selectedSlot);
  const selectSlot = useCallback((slot: string) => { setSelectedSlot(slot); setPreviewCode(KEY_DEFINITIONS.find(key => key.slot === slot)?.code ?? null); }, []);
  const changeTab = (next: Tab) => { setTab(next); setCaptureKey(false); setPreviewCode(null); };

  useEffect(() => {
    if (tab !== 'images' || !captureKey || modalOpen) return;
    const listener = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && (event.target.matches('textarea,select,input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button])') || event.target.isContentEditable)) return;
      const key = KEY_DEFINITIONS.find(key => key.code === event.code);
      if (!key) return;
      event.preventDefault();
      if (!state?.settings.keyGroups.includes(key.group)) {
        notify('입력·움직임에서 이 키 그룹을 먼저 선택해주세요.');
        return;
      }
      setImageTab('keyboard'); selectSlot(key.slot);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [tab, captureKey, selectSlot, state?.settings.keyGroups, notify, modalOpen]);

  const replayPreview = useCallback(() => {
    const preview = previewRef.current;
    if (!preview) return;
    preview.reset();
    if (previewCode) {
      preview.consume({ type: 'key', phase: 'down', code: previewCode });
      if (tab !== 'images') preview.consume({ type: 'key', phase: 'up', code: previewCode });
    }
    else if (tab === 'images') {
      const button = selectedSlot === 'mouse_left_down.png' ? 'left' : selectedSlot === 'mouse_right_down.png' ? 'right' : selectedSlot === 'mouse_middle_down.png' ? 'middle' : null;
      if (button) preview.consume({ type: 'button', phase: 'down', button });
      if (selectedSlot === 'mouse_wheel_up.png' || selectedSlot === 'mouse_wheel_down.png') preview.consume({ type: 'wheel', direction: selectedSlot.includes('_up') ? 'up' : 'down' });
    }
  }, [previewCode, tab, selectedSlot]);
  useEffect(replayPreview, [replayPreview, state?.skin.id]);

  useEffect(() => {
    if (tab === 'images') return;
    return window.typebuddy.onInput(event => previewRef.current?.consume(event));
  }, [tab]);

  useEffect(() => {
    if (tab === 'images' || modalOpen) return;
    // Use the same local physical event for the preview and desktop pet.
    // This works in our own window even before global input is authorized.
    const down = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && (event.target.matches('textarea,select,input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button])') || event.target.isContentEditable)) return;
      const input = { type: 'key', phase: 'down', code: event.code, repeat: event.repeat } as const;
      previewRef.current?.consume(input);
      window.typebuddy.settingsKey(input);
    };
    const up = (event: KeyboardEvent) => {
      const input = { type: 'key', phase: 'up', code: event.code } as const;
      previewRef.current?.consume(input);
      window.typebuddy.settingsKey(input);
    };
    const release = () => previewRef.current?.consume({ type: 'reset', preservePose: true });
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
      release();
    };
  }, [tab, modalOpen]);

  const patchAsset = (patch: Partial<AssetTransform>) => perform(() => window.typebuddy.patchAsset(selectedSlot, patch));
  const patchRig = (patch: RigPatch) => perform(() => window.typebuddy.patchRig(patch));

  const enabledKeys = useMemo(() => state ? KEY_DEFINITIONS.filter(key => state.settings.keyGroups.includes(key.group)) : [], [state?.settings.keyGroups]);
  const loadedKeyCount = enabledKeys.filter(key => state?.skin.assets[key.slot]).length;
  const loadedCoreCount = CORE_SLOTS.filter(([slot]) => state?.skin.assets[slot]).length;

  if (!state) return <div className="settings-shell tb-loading"><div className="tb-loading-mark">t<span>•</span></div><h1>{loadError ? '설정을 불러오지 못했어요' : '친구를 불러오는 중이에요'}</h1><p>{loadError || '잠시만 기다려주세요.'}</p>{loadError && <Button icon="reset" onClick={() => { setLoadError(''); void window.typebuddy.getState().then(acceptState).catch(e => setLoadError(String(e))); }}>다시 시도</Button>}</div>;

  const settings = state.settings;
  const selectedAsset = state.skin.assets[selectedSlot];
  const selectedLabel = CORE_SLOTS.find(([slot]) => slot === selectedSlot)?.[1] || MOUSE_SLOTS.find(([slot]) => slot === selectedSlot)?.[1] || (selectedKey ? `${selectedKey.label} 누르기` : selectedSlot);
  const currentNav = NAV.find(item => item.id === tab)!;
  const previewSettings = { ...settings, paused: tab === 'images' ? false : settings.paused, keyboardEnabled: tab === 'images' ? true : settings.keyboardEnabled, keyGroups: tab === 'images' ? KEY_GROUPS.map(group => group.id) : settings.keyGroups, mouseButtonsEnabled: tab === 'images' ? true : settings.mouseButtonsEnabled, handEnabled: tab === 'images' ? true : settings.handEnabled, scale: 100 };
  const reset = (section: 'basic' | 'input' | 'all') => setConfirm({ title: section === 'all' ? '설정을 모두 초기화할까요?' : '이 분류의 설정을 초기화할까요?', detail: '등록한 이미지와 스킨은 유지됩니다. 설정값만 처음 상태로 돌아갑니다.', action: () => window.typebuddy.resetSettings(section) });

  const renderBasic = () => <>
    <Card title="캐릭터" subtitle="함께할 친구를 골라보세요. 선택하면 바로 바뀌어요." icon="spark">
      <div className="tb-character-grid" role="group" aria-label="캐릭터 선택">
        {state.skins.filter(skin => skin.builtin).map(character => <button
          type="button" key={character.id} className={`tb-character-option ${state.skin.id === character.id ? 'selected' : ''}`}
          aria-label={character.name} aria-pressed={state.skin.id === character.id} disabled={busy}
          onClick={() => { if (state.skin.id !== character.id) void perform(() => window.typebuddy.selectSkin(character.id)); }}
        >
          <span className="tb-character-art" aria-hidden="true">{character.preview && <PetCanvas skin={{ ...character, ...character.preview }} settings={{ ...settings, scale: 100, paused: true, eyesEnabled: false, handEnabled: false }}/>}</span>
          <span className="tb-character-name">{character.name}</span>
          <span className="tb-character-selected" aria-hidden="true">{state.skin.id === character.id ? <Icon name="check" size={12}/> : null}</span>
        </button>)}
      </div>
      <div className="tb-character-footer"><span>{state.skin.builtin ? '이미지와 움직임이 함께 바뀌고, 선택은 자동으로 저장돼요.' : `현재 ‘${state.skin.name}’ 사용자 스킨을 사용하고 있어요.`}</span><Button kind="quiet" icon="image" onClick={() => changeTab('images')}>내 스킨 관리</Button></div>
    </Card>
    <Card title="크기" subtitle="작업 공간에 어울리는 크기를 골라보세요." icon="sliders">
      <div className="tb-presets">{[{ label: '작게', value: 50 }, { label: '보통', value: 100 }, { label: '크게', value: 150 }, { label: '아주 크게', value: 200 }].map(item => <button type="button" key={item.value} className={settings.scale === item.value ? 'selected' : ''} onClick={() => update({ scale: item.value })}><span className="tb-size-dot" style={{ width: 10 + item.value / 15, height: 10 + item.value / 15 }}/><span>{item.label}</span></button>)}</div>
      <Range label="직접 조절" min={25} max={250} value={settings.scale} unit="%" onChange={value => update({ scale: value })}/>
    </Card>
    <Card title="흔들림" subtitle="키를 누르거나 클릭할 때 살짝 반응해요." icon="spark">
      <div className="tb-segmented">{[{ label: '없음', value: 0 }, { label: '1단계', value: 33 }, { label: '2단계', value: 66 }, { label: '3단계', value: 100 }].map(item => <button type="button" key={item.value} className={settings.shake === item.value ? 'selected' : ''} onClick={() => update({ shake: item.value })}>{item.label}</button>)}</div>
      <Range label="흔들림 강도" min={0} max={100} value={settings.shake} unit="%" onChange={value => update({ shake: value })}/>
      <div className="tb-inline-checks"><label><input type="checkbox" checked={settings.shakeOnKey} onChange={e => update({ shakeOnKey: e.target.checked })}/>키 입력할 때</label><label><input type="checkbox" checked={settings.shakeOnClick} onChange={e => update({ shakeOnClick: e.target.checked })}/>마우스 클릭할 때</label></div>
      <p className="tb-footnote">마우스 이동이나 캐릭터를 끌 때는 흔들리지 않아요.</p>
    </Card>
    <Card title="창" icon="folder">
      <Toggle label="항상 위에 고정" description="다른 창을 사용해도 친구가 보여요." checked={settings.alwaysOnTop} onChange={value => update({ alwaysOnTop: value })}/>
      <Toggle label="위치 잠금" description="드래그로 옮기는 동작만 잠가요. 우클릭 메뉴는 계속 사용할 수 있어요." checked={settings.positionLocked} onChange={value => update({ positionLocked: value })}/>
      <div className="tb-action-row"><span><span className="tb-row-label">캐릭터 위치 초기화</span><span className="tb-row-description">친구가 화면 밖으로 나갔을 때 사용하세요.</span></span><Button icon="reset" onClick={() => perform(() => window.typebuddy.resetPosition(), '화면 안으로 위치를 옮겼습니다.')}>위치 초기화</Button></div>
    </Card>
    <Card title="동작" icon="play">
      <Toggle label="로그인 시 자동 실행" description={state.loginStatus === 'requires-approval' ? '운영체제의 시작 프로그램 설정에서 승인이 필요해요.' : '컴퓨터에 로그인하면 친구도 함께 시작해요.'} checked={settings.openAtLogin} onChange={value => update({ openAtLogin: value })}/>
      <Toggle label="입력 반응 일시정지" description="캐릭터는 그대로 두고 키보드·마우스 반응을 쉬게 해요." checked={settings.paused} onChange={value => update({ paused: value })}/>
    </Card>
    <div className="tb-page-footer"><Button kind="quiet" icon="reset" onClick={() => reset('basic')}>기본 설정 초기화</Button></div>
  </>;

  const toggleGroup = (group: KeyGroup, checked: boolean) => update({ keyGroups: checked ? [...settings.keyGroups, group] : settings.keyGroups.filter(value => value !== group) });
  const renderInput = () => <>
    <Card title="키보드" subtitle="한영 전환과 관계없이 같은 자판 위치에 반응해요." icon="keyboard">
      <Toggle label="키보드 반응" checked={settings.keyboardEnabled} onChange={value => update({ keyboardEnabled: value })}/>
      <div className={`tb-key-groups ${!settings.keyboardEnabled ? 'is-disabled' : ''}`}>{KEY_GROUPS.map(group => { const keys = KEY_DEFINITIONS.filter(key => key.group === group.id); const count = keys.filter(key => state.skin.assets[key.slot]).length; return <label key={group.id}><input type="checkbox" checked={settings.keyGroups.includes(group.id)} disabled={!settings.keyboardEnabled} onChange={e => toggleGroup(group.id, e.target.checked)}/><span>{group.label}<small>{count}/{keys.length} 이미지</small></span></label>; })}</div>
      <p className="tb-footnote">키를 놓아도 각 손은 마지막 자판 위치를 유지해요. 이미지가 없는 키는 해당 손의 기본 자세를 사용해요.</p>
    </Card>
    <Card title="마우스" subtitle="커서를 따라 움직이는 눈과 손을 따로 조절하세요." icon="mouse">
      <Toggle label="클릭·스크롤 반응" description="등록한 버튼·휠 이미지가 있을 때 자세가 바뀌어요." checked={settings.mouseButtonsEnabled} onChange={value => update({ mouseButtonsEnabled: value })}/>
      <Toggle label="눈으로 커서 따라가기" checked={settings.eyesEnabled} onChange={value => update({ eyesEnabled: value })}/>
      <Toggle label="손으로 커서 따라가기" checked={settings.handEnabled} onChange={value => update({ handEnabled: value })}/>
      <Range label="추적 민감도" value={settings.trackingSensitivity} min={0.1} max={3} step={0.05} unit="×" onChange={value => update({ trackingSensitivity: value })} disabled={!settings.eyesEnabled && !settings.handEnabled}/>
      <Range label="눈 이동 범위" value={settings.eyeRange} min={0} max={30} unit="px" onChange={value => update({ eyeRange: value })} disabled={!settings.eyesEnabled}/>
      <Range label="손 이동 범위" value={settings.handRange} min={0} max={2} step={0.05} unit="×" onChange={value => update({ handRange: value })} disabled={!settings.handEnabled}/>
      <label className="tb-select-row"><span><span className="tb-row-label">추적할 화면</span><span className="tb-row-description">여러 모니터를 사용할 때 커서 범위를 정해요.</span></span><select value={settings.trackingScreen} onChange={e => update({ trackingScreen: e.target.value as AppSettings['trackingScreen'] })}><option value="pet">캐릭터가 있는 화면</option><option value="all">전체 모니터</option></select></label>
      <p className="tb-footnote">실제로 마우스를 움직이거나 클릭·스크롤하면 마우스 담당 손이 전환돼요. 키를 누르고 있는 동안에는 키 자세가 우선해요.</p>
    </Card>
    <div className="tb-page-footer"><Button kind="quiet" icon="reset" onClick={() => reset('input')}>입력·움직임 설정 초기화</Button></div>
  </>;

  const renderSlot = (slot: string, label: string) => <button type="button" key={slot} className={`tb-slot ${selectedSlot === slot ? 'selected' : ''}`} onClick={() => selectSlot(slot)}><span className="tb-slot-thumb">{state.skin.assets[slot] ? <img src={state.skin.assets[slot].url} alt=""/> : <Icon name="plus" size={20}/>}</span><span className="tb-slot-copy"><strong>{label}</strong><small>{slot}</small></span><span className={`tb-slot-status ${state.skin.assets[slot] ? 'is-present' : ''}`}>{state.skin.assets[slot] ? <Icon name="check" size={14}/> : '미등록'}</span></button>;

  const pointEditor = (label: string, key: keyof AppState['skin']['rig']['pivots']) => {
    const point = state.skin.rig.pivots[key];
    const change = (axis: number, value: number) => { const next: Point = [...point]; next[axis] = value; void patchRig({ pivots: { [key]: next } }); };
    return <div className="tb-point-row" key={key}><span>{label}</span><NumericField label="X" value={point[0]} min={0} max={state.skin.rig.canvas.width} onChange={value => change(0, value)}/><NumericField label="Y" value={point[1]} min={0} max={state.skin.rig.canvas.height} onChange={value => change(1, value)}/></div>;
  };

  const renderImages = () => <>
    <Card title="내 스킨" subtitle="기본 제공 캐릭터를 편집하면 나만의 사본으로 저장돼요." className="tb-skin-card">
      <div className="tb-skin-selector"><select aria-label="스킨 선택" value={state.skin.id} onChange={e => perform(() => window.typebuddy.selectSkin(e.target.value))}>{state.skins.map(skin => <option key={skin.id} value={skin.id}>{skin.name}{skin.builtin ? ' · 기본 제공' : ''}</option>)}</select><Button icon="plus" onClick={() => setNaming({ kind: 'new', value: '' })}>새로 만들기</Button></div>
      <div className="tb-skin-tools"><Button kind="quiet" icon="copy" onClick={() => setNaming({ kind: 'duplicate', value: `${state.skin.name} 사본` })}>복제</Button><Button kind="quiet" icon="edit" onClick={() => setNaming({ kind: 'rename', value: state.skin.name })}>이름 변경</Button><span className="tb-tool-spacer"/><Button kind="quiet" icon="download" onClick={() => perform(() => window.typebuddy.importSkin())}>가져오기</Button><Button kind="quiet" icon="upload" onClick={() => perform(() => window.typebuddy.exportSkin())}>내보내기</Button></div>
    </Card>
    <Card title="이미지 연결" subtitle="슬롯을 고르고, 같은 캔버스 크기의 투명 PNG를 넣어주세요." action={<Button icon="folder" onClick={() => perform(() => window.typebuddy.importAssets())} disabled={busy}>일괄 등록</Button>}>
      <div className="tb-image-tabs" role="tablist" aria-label="이미지 종류">{([{ id: 'core', label: '기본 부품', count: `${loadedCoreCount}/8` }, { id: 'keyboard', label: '키보드', count: `${loadedKeyCount}/${enabledKeys.length}` }, { id: 'mouse', label: '클릭·추가', count: '' }] as const).map(item => <button type="button" role="tab" aria-selected={imageTab === item.id} key={item.id} className={imageTab === item.id ? 'selected' : ''} onClick={() => { setImageTab(item.id); if (item.id === 'core') selectSlot('base.png'); if (item.id === 'mouse') selectSlot('mouse_left_down.png'); if (item.id === 'keyboard') selectSlot(enabledKeys[0]?.slot || 'key_q.png'); }}>{item.label}{item.count && <span>{item.count}</span>}</button>)}</div>
      {imageTab === 'core' && <div className="tb-slot-list">{CORE_SLOTS.map(([slot, label]) => renderSlot(slot, label))}</div>}
      {imageTab === 'mouse' && <><div className="tb-slot-list">{MOUSE_SLOTS.map(([slot, label]) => renderSlot(slot, label))}</div><p className="tb-footnote">클릭 이미지는 마우스 손만 교체해요. 위팔·아래팔은 넣지 않아도 돼요.</p></>}
      {imageTab === 'keyboard' && <><div className="tb-keyboard-toolbar"><label className="tb-capture-toggle"><input type="checkbox" checked={captureKey} onChange={e => setCaptureKey(e.target.checked)}/>실제 키로 선택</label><span>{captureKey ? '키를 누르면 해당 슬롯으로 이동해요' : '확인할 키를 눌러보세요'}</span></div>{settings.keyGroups.includes('letters') && <div className="tb-keyboard-grid">{['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((row, i) => <div className="tb-keyboard-row" key={row} style={{ paddingLeft: `${i * 14}px` }}>{row.split('').map(letter => { const key = KEY_DEFINITIONS.find(key => key.code === `Key${letter.toUpperCase()}`)!; return <button type="button" key={key.code} className={`${selectedSlot === key.slot ? 'selected' : ''} ${state.skin.assets[key.slot] ? 'has-image' : ''} ${!settings.keyGroups.includes('letters') ? 'group-disabled' : ''}`} aria-label={`${key.label} 이미지${state.skin.assets[key.slot] ? ' 등록됨' : ' 미등록'}`} onClick={() => selectSlot(key.slot)}>{key.label}<span/></button>; })}</div>)}</div>}<div className="tb-other-keys">{enabledKeys.filter(key => key.group !== 'letters').map(key => <button type="button" key={key.code} className={`${selectedSlot === key.slot ? 'selected' : ''} ${state.skin.assets[key.slot] ? 'has-image' : ''}`} onClick={() => selectSlot(key.slot)}>{key.label}</button>)}</div>{!enabledKeys.length && <p className="tb-empty-note">입력·움직임에서 사용할 키 그룹을 선택하세요.</p>}<p className="tb-footnote">등록된 키의 아래 점이 채워져요. 숫자·특수키는 입력·움직임에서 추가할 수 있어요.</p></>}
      <div className="tb-asset-editor"><div className="tb-asset-editor-heading"><span><strong>{selectedLabel}</strong><small>{selectedSlot}</small></span><span className={`tb-pill ${selectedAsset ? 'tb-pill-ok' : 'tb-pill-neutral'}`}>{selectedAsset ? '등록됨' : '이미지 없음'}</span></div><div className="tb-asset-actions"><Button kind="primary" icon="image" onClick={() => perform(() => window.typebuddy.pickAsset(selectedSlot))} disabled={busy}>{selectedAsset ? '이미지 교체' : '이미지 등록'}</Button>{selectedAsset && selectedSlot !== 'base.png' && <Button kind="quiet" onClick={() => setConfirm({ title: '이 슬롯의 이미지를 지울까요?', detail: '다른 슬롯의 이미지와 스킨은 그대로 유지됩니다. 다시 등록할 수 있어요.', action: () => window.typebuddy.clearAsset(selectedSlot) })} disabled={busy}>등록 해제</Button>}</div>
        {selectedKey && <label className="tb-select-row tb-select-row-compact"><span>이 키를 누르는 팔</span><select aria-label="이 키를 누르는 팔" value={state.skin.rig.keys[selectedKey.code]?.arm || selectedKey.arm} onChange={e => { const existing = state.skin.rig.keys[selectedKey.code]; void patchRig({ keys: { [selectedKey.code]: { ...existing, file: selectedSlot, arm: e.target.value as 'left' | 'right' } } }); }}><option value="left">화면 왼쪽 팔</option><option value="right">화면 오른쪽 팔</option></select></label>}
        {selectedAsset && <div className="tb-asset-transforms"><div className="tb-number-grid"><NumericField label="가로 위치" value={selectedAsset.offsetX} min={-state.skin.rig.canvas.width} max={state.skin.rig.canvas.width} onChange={value => void patchAsset({ offsetX: value })}/><NumericField label="세로 위치" value={selectedAsset.offsetY} min={-state.skin.rig.canvas.height} max={state.skin.rig.canvas.height} onChange={value => void patchAsset({ offsetY: value })}/><NumericField label="이미지 배율" value={selectedAsset.scale} min={0.1} max={4} step={0.01} onChange={value => void patchAsset({ scale: value })}/></div><Button kind="quiet" icon="reset" onClick={() => void patchAsset({ offsetX: 0, offsetY: 0, scale: 1 })}>정렬 초기화</Button></div>}
      </div>
    </Card>
    <Card title="기준점 조정" subtitle="처음 만든 스킨이라면 눈과 팔이 연결되는 위치를 맞춰주세요.">
      <details className="tb-details"><summary>눈·어깨·팔 관절 좌표 <Icon name="chevron" size={16}/></summary><div className="tb-points"><p className="tb-footnote">좌상단이 (0, 0)인 {state.skin.rig.canvas.width} × {state.skin.rig.canvas.height} 이미지 좌표예요.</p>{pointEditor('왼쪽 어깨', 'shoulder_left')}{pointEditor('오른쪽 어깨', 'shoulder_right')}{pointEditor('마우스 팔꿈치', 'mouse_elbow')}{pointEditor('마우스 손목', 'mouse_wrist')}{state.skin.rig.eyes.map((eye, index) => <div className="tb-point-row" key={eye.side}><span>{eye.side === 'left' ? '왼쪽' : '오른쪽'} 눈 중심</span>{[0,1].map(axis => <NumericField key={axis} label={axis === 0 ? 'X' : 'Y'} value={eye.center[axis]} min={0} max={axis === 0 ? state.skin.rig.canvas.width : state.skin.rig.canvas.height} onChange={value => { const eyes = state.skin.rig.eyes.map((item, i) => i === index ? { ...item, center: item.center.map((v, a) => a === axis ? value : v) as Point } : item); void patchRig({ eyes }); }}/>)}</div>)}<label className="tb-select-row tb-select-row-compact"><span>마우스를 사용하는 팔</span><select value={state.skin.rig.mouse_arm_side} onChange={e => void patchRig({ mouse_arm_side: e.target.value as 'left'|'right' })}><option value="left">화면 왼쪽 팔</option><option value="right">화면 오른쪽 팔</option></select></label></div></details>
    </Card>
    <div className="tb-page-footer"><Button kind="quiet" icon="download" onClick={() => perform(() => window.typebuddy.exportChecklist())}>필요한 이미지 목록 저장</Button><span>투명 PNG · 같은 캔버스 · 같은 기준점</span></div>
  </>;

  const renderAbout = () => <>
    <Card title="입력 연결" icon="keyboard"><div className="tb-connection"><span className={`tb-status-dot ${state.inputStatus.state === 'ready' ? 'is-ready' : 'is-warning'}`}/><div><strong>{STATUS_LABELS[state.inputStatus.state]}</strong><p>{state.inputStatus.message}</p></div></div><div className="tb-button-row">{state.platform === 'darwin' && <><Button kind="primary" icon="check" onClick={() => perform(() => window.typebuddy.permission('request'))} disabled={busy}>입력 권한 요청</Button><Button icon="external" onClick={() => perform(() => window.typebuddy.permission('settings'))}>시스템 설정 열기</Button></>}<Button icon="reset" onClick={() => perform(() => window.typebuddy.permission('retry'))} disabled={busy}>다시 연결</Button></div><p className="tb-footnote">입력 문장을 저장하거나 전송하지 않아요. 현재 자세를 표시하는 데 필요한 키와 버튼 상태만 사용해요.</p></Card>
    <Card title="TypeBuddy" subtitle="내 작업 공간의 작은 친구."><div className="tb-info-list"><div><span>앱 버전</span><strong>{state.version}</strong></div><div><span>운영체제</span><strong>{state.platform === 'darwin' ? 'macOS · Apple Silicon' : state.platform === 'win32' ? 'Windows' : '개발 환경'}</strong></div><div><span>현재 스킨</span><strong>{state.skin.name}</strong></div><div><span>자동 실행</span><strong>{state.loginStatus === 'enabled' ? '켜짐' : state.loginStatus === 'requires-approval' ? 'OS 승인 필요' : '꺼짐'}</strong></div></div><Button icon="reset" onClick={() => perform(() => window.typebuddy.checkUpdate())} disabled={busy}>업데이트 확인</Button></Card>
    <Card title="설정 관리"><div className="tb-action-row"><span><span className="tb-row-label">모든 설정 초기화</span><span className="tb-row-description">크기와 입력 옵션을 처음 값으로 되돌려요. 이미지와 스킨은 유지돼요.</span></span><Button icon="reset" onClick={() => reset('all')}>초기화</Button></div></Card>
  </>;

  return <div className="settings-shell">
    <aside className="settings-sidebar"><div className="tb-brand"><span className="tb-brand-symbol">t<span/></span><div><strong>TypeBuddy</strong><small>내 작업 공간의 친구</small></div></div><span className="tb-nav-label">설정</span><nav aria-label="설정 분류">{NAV.map(item => <button type="button" key={item.id} className={tab === item.id ? 'selected' : ''} onClick={() => changeTab(item.id)} aria-current={tab === item.id ? 'page' : undefined}><Icon name={item.icon} size={19}/><span>{item.label}</span>{tab === item.id && <span className="tb-nav-dot"/>}</button>)}</nav><div className="tb-sidebar-bottom"><button type="button" className="tb-connection-shortcut" onClick={() => changeTab('about')}><span className={`tb-status-dot ${state.inputStatus.state === 'ready' ? 'is-ready' : 'is-warning'}`}/><span>{STATUS_LABELS[state.inputStatus.state]}</span><Icon name="chevron" size={14}/></button><span className="tb-version">TypeBuddy {state.version}</span></div></aside>
    <main className="settings-main"><header className="tb-page-header"><div><span className="tb-eyebrow">조금 더 나답게</span><h1>{currentNav.label}</h1><p>{currentNav.description}</p></div><span className="tb-autosave" aria-live="polite"><Icon name={saving ? 'sliders' : 'check'} size={14}/>{saving ? '저장 중…' : '자동 저장'}</span></header><div className="settings-layout"><div className="settings-page">{tab === 'basic' ? renderBasic() : tab === 'input' ? renderInput() : tab === 'images' ? renderImages() : renderAbout()}</div><aside className="tb-preview-column"><div className="tb-preview-card"><div className="tb-preview-heading"><span>미리보기</span><span className="tb-live"><span/>LIVE</span></div><div className="tb-preview-stage" onPointerMove={e => { const box = e.currentTarget.getBoundingClientRect(); previewRef.current?.consume({ type: 'pointer', x: (e.clientX-box.left)/box.width*2-1, y: (e.clientY-box.top)/box.height*2-1 }); }} onPointerLeave={() => previewRef.current?.consume({ type:'pointer',x:0,y:0 })}><div className="tb-preview-canvas" style={{ width: `${Math.min(100, 66 * settings.scale / 100)}%` }}><PetCanvas ref={previewRef} skin={state.skin} settings={previewSettings} onReady={replayPreview}/></div><span className="tb-preview-ground"/></div><div className="tb-preview-caption"><strong>{state.skin.name}</strong><span>{previewCode ? `${KEY_DEFINITIONS.find(key=>key.code===previewCode)?.label || previewCode} 누르는 모습` : tab === 'images' ? selectedLabel : '키를 누르거나 커서를 움직여 반응을 확인하세요'}</span></div><div className="tb-preview-controls"><button type="button" onClick={() => { setPreviewCode(null); previewRef.current?.reset(); }}><Icon name="reset" size={14}/>기본 자세</button><button type="button" onClick={() => { const code = previewCode === 'KeyQ' ? 'KeyW' : 'KeyQ'; setPreviewCode(code); }}><Icon name="keyboard" size={14}/>키 반응</button><button type="button" onClick={() => { previewRef.current?.consume({ type:'button',phase:'down',button:'left' }); setTimeout(() => previewRef.current?.consume({ type:'button',phase:'up',button:'left' }),180); }}><Icon name="mouse" size={14}/>클릭</button></div></div><div className="tb-preview-note"><Icon name="info" size={16}/><p>{tab === 'images' ? '왼쪽·오른쪽은 화면을 보는 사람 기준이에요. 키를 고르면 해당 자세를 확인할 수 있어요.' : state.inputStatus.state === 'permission-required' ? '설정 창에서는 키 반응을 확인할 수 있어요. 다른 앱에서도 반응하려면 정보·권한에서 입력 모니터링을 허용해주세요.' : '바꾼 설정은 화면의 친구에게 바로 적용돼요. 마우스 오른쪽 버튼으로 언제든 설정을 열 수 있어요.'}</p></div>{settings.paused && <div className="tb-paused-note"><Icon name="pause" size={16}/><span>입력 반응을 쉬고 있어요.</span><button type="button" onClick={() => update({ paused:false })}>재개</button></div>}</aside></div></main>
    {toast && <div role={toast.error ? 'alert' : 'status'} className={`tb-toast ${toast.error ? 'is-error' : ''}`}><Icon name={toast.error ? 'alert' : 'check'} size={17}/><span>{toast.text}</span><button type="button" aria-label="알림 닫기" onClick={() => setToast(null)}><Icon name="close" size={14}/></button></div>}
    {naming && <div className="tb-modal-backdrop" onPointerDown={e => { if(e.target===e.currentTarget)setNaming(null); }}><form className="tb-modal" role="dialog" aria-modal="true" aria-labelledby="naming-title" onSubmit={e => { e.preventDefault(); const { kind, value } = naming; if (!value.trim()) return; setNaming(null); void perform(() => kind === 'new' ? window.typebuddy.createSkin(value.trim()) : kind === 'duplicate' ? window.typebuddy.duplicateSkin(value.trim()) : window.typebuddy.renameSkin(value.trim()), kind === 'rename' ? '스킨 이름을 바꿨습니다.' : '스킨을 준비했습니다.'); }}><h2 id="naming-title">{naming.kind === 'new' ? '새 스킨 만들기' : naming.kind === 'duplicate' ? '스킨 복제' : '스킨 이름 변경'}</h2><p>{naming.kind === 'new' ? '빈 스킨에 준비한 이미지를 연결해보세요.' : '알아보기 쉬운 이름을 붙여주세요.'}</p><label className="tb-modal-field">스킨 이름<input autoFocus value={naming.value} maxLength={60} placeholder="예: 나의 첫 번째 친구" onChange={e => setNaming({ ...naming, value:e.target.value })}/></label><div className="tb-modal-actions"><Button onClick={() => setNaming(null)}>취소</Button><button type="submit" className="tb-button tb-button-primary" disabled={!naming.value.trim()}>저장</button></div></form></div>}
    {confirm && <div className="tb-modal-backdrop"><div className="tb-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><h2 id="confirm-title">{confirm.title}</h2><p>{confirm.detail}</p><div className="tb-modal-actions"><Button onClick={() => setConfirm(null)}>취소</Button><Button kind="primary" onClick={() => { const action = confirm.action; setConfirm(null); void perform(action, '변경했습니다.'); }}>확인</Button></div></div></div>}
  </div>;
}
