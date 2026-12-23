import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { AppState, InputEvent } from '../../shared/types';
import { PetCanvas } from '../components/PetCanvas';
import type { PetCanvasHandle } from '../components/PetCanvas';
import './pet.css';

interface Drag { pointerId: number; startX: number; startY: number; started: boolean }

export default function PetWindow() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const stateRef = useRef(state);
  const canvasRef = useRef<PetCanvasHandle>(null);
  const dragRef = useRef<Drag | null>(null);
  const interactiveRef = useRef<boolean | null>(null);
  stateRef.current = state;

  const setInteractive = (interactive: boolean) => {
    if (dragRef.current?.started) interactive = true;
    if (interactive !== interactiveRef.current) {
      interactiveRef.current = interactive;
      window.typebuddy.setInteractive(interactive);
    }
  };

  useEffect(() => {
    const unsubscribeState = window.typebuddy.onState(next => setState(next));
    const unsubscribeInput = window.typebuddy.onInput((event: InputEvent) => {
      if (!dragRef.current?.started || event.type === 'reset') canvasRef.current?.consume(event);
      if (event.type === 'pointer') {
        const local = event as InputEvent & { localX?: number; localY?: number };
        if (typeof local.localX === 'number' && typeof local.localY === 'number') {
          setInteractive(canvasRef.current?.hitTest(local.localX, local.localY) ?? false);
        }
      }
    });
    window.typebuddy.getState().then(setState).catch(reason => setError(String(reason)));
    return () => { unsubscribeState(); unsubscribeInput(); };
  }, []);

  useEffect(() => {
    if (state?.settings.positionLocked && dragRef.current) endDrag();
  }, [state?.settings.positionLocked]);

  const endDrag = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.started) void window.typebuddy.dragEnd();
  };

  const pointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || stateRef.current?.settings.positionLocked || !canvasRef.current?.hitTest(event.clientX, event.clientY)) return;
    event.preventDefault();
    dragRef.current = { pointerId: event.pointerId, startX: event.screenX, startY: event.screenY, started: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = { x: event.screenX - drag.startX, y: event.screenY - drag.startY };
    if (!drag.started && Math.hypot(delta.x, delta.y) >= 4) {
      drag.started = true;
      setDragging(true);
      canvasRef.current?.consume({ type: 'reset', preservePose: true });
      void window.typebuddy.dragStart();
    }
    if (drag.started) window.typebuddy.dragMove(delta);
  };

  if (!state) return error ? <div className="pet-error"><span>캐릭터를 불러오지 못했어요.</span><button onClick={() => void window.typebuddy.openSettings()}>설정 열기</button></div> : null;
  return <main
    className={`pet-window${dragging ? ' is-dragging' : ''}${state.settings.positionLocked ? ' is-locked' : ''}`}
    aria-label="TypeBuddy 데스크톱 펫"
    onPointerDown={pointerDown}
    onPointerMove={pointerMove}
    onPointerUp={endDrag}
    onPointerCancel={endDrag}
    onLostPointerCapture={endDrag}
    onContextMenu={event => {
      event.preventDefault();
      if (!canvasRef.current?.hitTest(event.clientX, event.clientY)) return;
      endDrag();
      void window.typebuddy.showPetMenu();
    }}
  >
    <PetCanvas ref={canvasRef} skin={state.skin} settings={state.settings} onHitTest={setInteractive} />
  </main>;
}
