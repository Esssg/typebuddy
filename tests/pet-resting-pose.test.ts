import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../src/shared/defaults';
import { createInputState, keyForArm, reduceInput } from '../src/core/input';
import type { InputEvent, SkinRig } from '../src/shared/types';

const rig:Pick<SkinRig,'keys'|'mouse_arm_side'>={keys:{},mouse_arm_side:'left'};
const settings={...DEFAULT_SETTINGS,shake:33};
const key=(code:string,phase:'down'|'up'):InputEvent=>({type:'key',code,phase});

test('the K/ㅏ posture remains after releasing the physical key',()=>{
  let s=reduceInput(createInputState(),key('KeyK','down'),settings,0,rig);
  s=reduceInput(s,key('KeyK','up'),settings,10,rig);
  assert.deepEqual(s.pressed,[]);
  assert.equal(keyForArm(s,settings,rig,'left'),'KeyK');
});

test('alternating hands retain each hand’s last position instead of returning to the mouse',()=>{
  let s=createInputState();
  for(const [i,code] of ['KeyK','KeyA','KeyL','KeyS'].entries()){
    s=reduceInput(s,key(code,'down'),settings,i*20,rig);
    s=reduceInput(s,key(code,'up'),settings,i*20+10,rig);
  }
  assert.equal(keyForArm(s,settings,rig,'left'),'KeyL');
  assert.equal(keyForArm(s,settings,rig,'right'),'KeyS');
});

test('cursor synchronization cannot steal the resting keyboard pose',()=>{
  let s=reduceInput(createInputState(),key('KeyK','down'),settings,0,rig);
  s=reduceInput(s,key('KeyK','up'),settings,10,rig);
  s=reduceInput(s,{type:'pointer',x:0.7,y:-0.4,moved:false},settings,20,rig);
  assert.deepEqual(s.pointer,[0.7,-0.4]);
  assert.equal(keyForArm(s,settings,rig,'left'),'KeyK');
  // Physical movement may occur even when normalized coordinates are clamped.
  s=reduceInput(s,{type:'pointer',x:0.7,y:-0.4,moved:true},settings,30,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),null);
});

test('actual mouse use switches only its own arm; typing with the other arm does not switch it back',()=>{
  let s=createInputState();
  for(const code of ['KeyK','KeyA']){
    s=reduceInput(s,key(code,'down'),settings,0,rig);
    s=reduceInput(s,key(code,'up'),settings,10,rig);
  }
  s=reduceInput(s,{type:'pointer',x:0.2,y:0,moved:true},settings,20,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),null);
  assert.equal(keyForArm(s,settings,rig,'right'),'KeyA');
  s=reduceInput(s,key('KeyS','down'),settings,30,rig);
  s=reduceInput(s,key('KeyS','up'),settings,40,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),null);
  assert.equal(keyForArm(s,settings,rig,'right'),'KeyS');
});

test('a held keyboard key takes priority over mouse activity until it is released',()=>{
  let s=reduceInput(createInputState(),key('KeyK','down'),settings,0,rig);
  s=reduceInput(s,{type:'button',phase:'down',button:'left'},settings,10,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),'KeyK');
  s=reduceInput(s,key('KeyK','up'),settings,20,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),null);
  s=reduceInput(s,key('KeyL','down'),settings,30,rig);
  s=reduceInput(s,key('KeyL','up'),settings,40,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),'KeyL');
});

test('click and scroll select the mouse independently of cursor tracking',()=>{
  const noTracking={...settings,handEnabled:false};
  let s=reduceInput(createInputState(),key('KeyK','down'),noTracking,0,rig);
  s=reduceInput(s,key('KeyK','up'),noTracking,10,rig);
  s=reduceInput(s,{type:'pointer',x:1,y:1,moved:true},noTracking,20,rig);
  assert.equal(keyForArm(s,noTracking,rig,'left'),'KeyK');
  s=reduceInput(s,{type:'wheel',direction:'up'},noTracking,30,rig);
  assert.equal(keyForArm(s,noTracking,rig,'left'),null);
  s=reduceInput(s,key('KeyK','down'),noTracking,40,rig);
  s=reduceInput(s,key('KeyK','up'),noTracking,50,rig);
  s=reduceInput(s,{type:'button',button:'right',phase:'down'},noTracking,60,rig);
  assert.equal(keyForArm(s,noTracking,rig,'left'),null);
});

test('custom key-to-arm mapping and a right-side mouse are respected',()=>{
  const custom:typeof rig={mouse_arm_side:'right',keys:{KeyQ:{file:'key_q.png',arm:'left'},KeyK:{file:'key_k.png',arm:'right'}}};
  let s=createInputState();
  for(const code of ['KeyQ','KeyK']){
    s=reduceInput(s,key(code,'down'),settings,0,custom);
    s=reduceInput(s,key(code,'up'),settings,10,custom);
  }
  assert.equal(keyForArm(s,settings,custom,'left'),'KeyQ');
  assert.equal(keyForArm(s,settings,custom,'right'),'KeyK');
  s=reduceInput(s,{type:'pointer',x:0.5,y:0,moved:true},settings,20,custom);
  assert.equal(keyForArm(s,settings,custom,'left'),'KeyQ');
  assert.equal(keyForArm(s,settings,custom,'right'),null);
});

test('UI focus changes release physical input without discarding a hand’s last position',()=>{
  let s=reduceInput(createInputState(),key('KeyK','down'),settings,0,rig);
  s=reduceInput(s,{type:'reset',preservePose:true},settings,10,rig);
  assert.deepEqual(s.pressed,[]);
  assert.equal(keyForArm(s,settings,rig,'left'),'KeyK');
  s=reduceInput(s,{type:'reset'},settings,20,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),null);
});

test('a repeated tap retains the same posture and still triggers its own shake',()=>{
  let s=reduceInput(createInputState(),key('KeyK','down'),settings,0,rig);
  s=reduceInput(s,key('KeyK','up'),settings,10,rig);
  s=reduceInput(s,key('KeyK','down'),settings,50,rig);
  assert.equal(keyForArm(s,settings,rig,'left'),'KeyK');
  assert.equal(s.shakeAt,50);
  assert.equal(keyForArm(s,{...settings,keyboardEnabled:false},rig,'left'),null);
  assert.equal(keyForArm(s,{...settings,paused:true},rig,'left'),null);
});
