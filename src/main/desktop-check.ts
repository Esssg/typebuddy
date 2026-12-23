import type { BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AppState, InputEvent } from '../shared/types';
import { BUILTIN_CHARACTERS } from '../shared/characters';

/** Runs only in an explicitly requested, isolated test profile. No debugger port. */
export async function desktopCheck(options:{pet:BrowserWindow;settings:BrowserWindow;state:()=>AppState;sendInput:(event:InputEvent)=>void;report:string}):Promise<boolean>{
  const {pet,settings,state,sendInput,report}=options;
  const checks:string[]=[];
  const wait=async(test:()=>boolean|Promise<boolean>,label:string)=>{
    const started=Date.now();
    while(!await test()){
      if(Date.now()-started>15000)throw new Error(`Timed out: ${label}`);
      await new Promise(r=>setTimeout(r,50));
    }
  };
  const assert=(value:unknown,label:string)=>{if(!value)throw new Error(label);};
  const frame=()=>new Promise(r=>setTimeout(r,100));
  const pixels=()=>pet.webContents.executeJavaScript("document.querySelector('canvas').toDataURL()");
  let ok=false;
  try{
    await wait(async()=>!settings.webContents.isLoading()&&await settings.webContents.executeJavaScript("!!document.querySelector('.tb-card')"),'settings renderer');
    await wait(async()=>!pet.webContents.isLoading()&&await pet.webContents.executeJavaScript("!!document.querySelector('canvas') && document.querySelector('canvas').getContext('2d').getImageData(512,300,1,1).data[3]>0"),'pet images');
    assert(Object.keys(state().skin.assets).length===36,'Bundled 36 images must load');
    checks.push('Two real desktop windows, isolated preload bridge and 36 image assets');
    assert(state().skins.filter(skin=>skin.builtin).length===5,'All five bundled characters must load');
    await wait(()=>settings.webContents.executeJavaScript("document.querySelectorAll('.tb-character-art canvas').length===5 && [...document.querySelectorAll('.tb-character-art canvas')].every(canvas=>canvas.getContext('2d').getImageData(512,300,1,1).data[3]>0)"),'five character thumbnails');
    await settings.webContents.executeJavaScript("window.typebuddy.updateSettings({shake:0,eyesEnabled:false,handEnabled:false})");
    await fs.mkdir(path.dirname(report),{recursive:true});
    const characterFrames=new Set<string>();
    for(const character of BUILTIN_CHARACTERS){
      await settings.webContents.executeJavaScript(`document.querySelector('.tb-character-option[aria-label=${JSON.stringify(character.name)}]').click()`);
      await wait(()=>state().skin.id===character.id&&settings.webContents.executeJavaScript(`document.querySelector('.tb-character-option[aria-label=${JSON.stringify(character.name)}]').getAttribute('aria-pressed')==='true'`),'selected '+character.name);
      await new Promise(r=>setTimeout(r,500));
      assert(await pet.webContents.executeJavaScript(`document.querySelector('canvas').getAttribute('aria-label')===${JSON.stringify(character.name+' 캐릭터')}`),'Desktop canvas must switch to '+character.name);
      assert(await settings.webContents.executeJavaScript(`document.querySelector('.tb-preview-canvas canvas').getAttribute('aria-label')===${JSON.stringify(character.name+' 캐릭터')}`),'Settings preview must switch to '+character.name);
      characterFrames.add(await pixels());
      await fs.writeFile(path.join(path.dirname(report),`character-${character.id}.png`),(await pet.webContents.capturePage()).toPNG());
      settings.hide();
      await settings.webContents.executeJavaScript("window.typebuddy.updateSettings({handEnabled:true,handRange:2,trackingSensitivity:2})");
      pet.webContents.send('typebuddy:input',{type:'reset'} satisfies InputEvent);
      for(const [label,x,y] of [['top-left',-1,-1],['top-right',1,-1],['bottom-left',-1,1],['bottom-right',1,1]] as const){
        pet.webContents.send('typebuddy:input',{type:'pointer',x,y,moved:true} satisfies InputEvent);
        await new Promise(r=>setTimeout(r,600));
        assert(await pixels()!==[...characterFrames].at(-1), 'Mouse tracking must move '+character.name);
        await fs.writeFile(path.join(path.dirname(report),`mouse-${character.id}-${label}.png`),(await pet.webContents.capturePage()).toPNG());
      }
      await settings.webContents.executeJavaScript("window.typebuddy.updateSettings({handEnabled:false,handRange:1,trackingSensitivity:1})");
      pet.webContents.send('typebuddy:input',{type:'reset'} satisfies InputEvent);await frame();
      const neutral=await pixels();
      const mouseURL=state().skin.assets['mouse_hand.png'].url;
      assert(await pet.webContents.executeJavaScript(`(async()=>{
        const image=new Image();image.crossOrigin='anonymous';image.src=${JSON.stringify(mouseURL)};await image.decode();
        const source=document.createElement('canvas');source.width=1024;source.height=1024;
        source.getContext('2d').drawImage(image,0,0);
        const expected=source.getContext('2d').getImageData(225,680,82,79).data;
        const actual=document.querySelector('canvas').getContext('2d').getImageData(225,680,82,79).data;
        for(let i=0;i<expected.length;i+=4)if(expected[i+3]===255&&
          (actual[i]!==expected[i]||actual[i+1]!==expected[i+1]||actual[i+2]!==expected[i+2]||actual[i+3]!==255))return false;
        return true;
      })().catch(error=>{throw new Error(String(error))})`),'Wrist correction must preserve the original mouse pixels for '+character.name);
      for(const button of ['left','right'] as const){
        pet.webContents.send('typebuddy:input',{type:'button',button,phase:'down'} satisfies InputEvent);await frame();
        assert(await pixels()!==neutral,button+' click must change '+character.name+' hand');
        await fs.writeFile(path.join(path.dirname(report),`mouse-${character.id}-${button}-click.png`),(await pet.webContents.capturePage()).toPNG());
        pet.webContents.send('typebuddy:input',{type:'button',button,phase:'up'} satisfies InputEvent);await frame();
        assert(await pixels()===neutral,'Releasing '+button+' must restore '+character.name+' neutral wrist');
      }
    }
    assert(characterFrames.size===5,'Each character must render different artwork');
    await settings.webContents.executeJavaScript("document.querySelector('.tb-character-option[aria-label=치이카와]').click()");
    await wait(()=>state().skin.id==='default','restore Chiikawa');
    await new Promise(r=>setTimeout(r,500));
    checks.push('All five character buttons and layered thumbnails load; real clicks switch both settings preview and desktop artwork');
    checks.push('All five mouse arms render at four tracking extremes and both click poses; button release restores the same wrist and mouse');
    await settings.webContents.executeJavaScript("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='크게').click()");
    await wait(()=>state().settings.scale===150,'size setting');
    assert(pet.getBounds().width>360,'Size preset must resize the native pet window');
    await settings.webContents.executeJavaScript("window.typebuddy.updateSettings({scale:100,shake:0,eyesEnabled:false,handEnabled:false,positionLocked:false})");
    checks.push('Settings UI click persists size and resizes the actual desktop window');
    settings.hide();await frame();
    const idle=await pixels();
    sendInput({type:'key',code:'KeyQ',phase:'down'});await frame();
    const q=await pixels();assert(q!==idle,'Q must change the rendered pose');
    sendInput({type:'key',code:'KeyQ',phase:'up'});await frame();
    assert(await pixels()===q,'Releasing Q must retain its last posture');
    sendInput({type:'key',code:'KeyW',phase:'down'});await frame();
    const w=await pixels();assert(w!==q,'Q and W must be different poses');
    sendInput({type:'key',code:'KeyW',phase:'up'});await frame();
    assert(await pixels()===w,'Releasing W must retain its last posture');
    sendInput({type:'key',code:'KeyK',phase:'down'});await frame();
    const both=await pixels();assert(both!==w,'K/ㅏ must change the mouse-side arm while retaining W');
    sendInput({type:'key',code:'KeyK',phase:'up'});await frame();
    assert(await pixels()===both,'The mouse-side K/ㅏ posture must remain after key release');
    sendInput({type:'button',phase:'down',button:'left'});await frame();
    const click=await pixels();assert(click!==both,'A real mouse button event must switch the mouse-side arm');
    sendInput({type:'button',phase:'up',button:'left'});await frame();
    assert(await pixels()===w,'Releasing the click must retain W on the other arm');
    sendInput({type:'reset'});await frame();
    assert(await pixels()===idle,'An explicit reset restores idle');
    checks.push('Q/W and mouse-side K/ㅏ poses stay after release; mouse clicks switch only their own arm');
    await fs.mkdir(path.dirname(report),{recursive:true});
    await fs.writeFile(path.join(path.dirname(report),'pet-desktop.png'),(await pet.webContents.capturePage()).toPNG());
    const before=pet.getBounds();
    await pet.webContents.executeJavaScript("window.typebuddy.dragStart().then(()=>{window.typebuddy.dragMove({x:-40,y:-20});return window.typebuddy.dragEnd()})");
    await frame();
    const moved=pet.getBounds();assert(moved.x===before.x-40&&moved.y===before.y-20,'Drag IPC must move the native window');
    await settings.webContents.executeJavaScript("window.typebuddy.updateSettings({positionLocked:true})");
    await pet.webContents.executeJavaScript("window.typebuddy.dragStart().then(()=>{window.typebuddy.dragMove({x:-40,y:-20});return window.typebuddy.dragEnd()})");
    await frame();const locked=pet.getBounds();assert(locked.x===moved.x&&locked.y===moved.y,'Position lock must block movement');
    checks.push('Drag IPC changes real native bounds; position lock rejects movement');
    settings.show();settings.focus();
    await wait(()=>settings.isFocused(),'focused settings window');
    await frame();
    const previewPixels=()=>settings.webContents.executeJavaScript("document.querySelector('.tb-preview-canvas canvas').toDataURL()");
    const previewIdle=await previewPixels();
    const petBeforeLocal=await pixels();
    await settings.webContents.executeJavaScript("window.dispatchEvent(new KeyboardEvent('keydown',{key:'ㅏ',code:'KeyK'}));");
    await frame();const previewK=await previewPixels();
    assert(previewK!==previewIdle,'Local physical keyboard input must change the focused settings preview');
    const petK=await pixels();assert(petK!==petBeforeLocal,'The same focused settings key must reach the desktop pet through IPC');
    await settings.webContents.executeJavaScript("window.dispatchEvent(new KeyboardEvent('keyup',{key:'ㅏ',code:'KeyK'}));");
    await frame();assert(await previewPixels()===previewK,'The settings preview must retain its key posture after release');
    assert(await pixels()===petK,'The desktop pet must also retain the settings key posture after release');
    await settings.webContents.executeJavaScript("const field=document.createElement('input');document.body.append(field);field.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyQ',bubbles:true}));field.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyQ',bubbles:true}));field.remove();");
    await frame();assert(await pixels()===petK&&await previewPixels()===previewK,'Typing into settings text fields must not reach either character');
    await pet.webContents.executeJavaScript("window.typebuddy.settingsKey({type:'key',code:'KeyQ',phase:'down'})");
    await frame();assert(await pixels()===petK,'The desktop renderer cannot impersonate focused settings input');
    checks.push('Focused settings keys reach both preview and desktop pet; both retain posture after release');
    await settings.webContents.executeJavaScript("[...document.querySelectorAll('nav button')].find(b=>b.textContent.trim()==='이미지').click()");
    await wait(()=>settings.webContents.executeJavaScript("!!document.querySelector('.tb-skin-selector')"),'image editor');
    await settings.webContents.executeJavaScript("[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent.includes('키보드')).click()");
    await settings.webContents.executeJavaScript("const c=document.querySelector('.tb-capture-toggle input');c.click();c.focus();");
    await frame();
    await settings.webContents.executeJavaScript("document.querySelector('.tb-capture-toggle input').dispatchEvent(new KeyboardEvent('keydown',{key:'ㅈ',code:'KeyW',bubbles:true,cancelable:true}));");
    await wait(()=>settings.webContents.executeJavaScript("document.querySelector('.tb-asset-editor-heading').textContent.includes('key_w.png')"),'physical key capture');
    checks.push('Image editor captures physical KeyW from a focused checkbox, including Korean input');
    const custom=await settings.webContents.executeJavaScript("window.typebuddy.patchAsset('key_q.png',{offsetX:1})");
    assert(!custom.skin.builtin&&custom.skin.assets['key_q.png'].offsetX===1,'Editing built-in skin must create a custom copy');
    const original=await settings.webContents.executeJavaScript("window.typebuddy.selectSkin('default')");
    assert(original.skin.assets['key_q.png'].offsetX===0,'Original skin must remain unchanged');
    await settings.webContents.executeJavaScript("window.typebuddy.updateSettings({positionLocked:false,eyesEnabled:true,handEnabled:true})");
    await settings.webContents.executeJavaScript("[...document.querySelectorAll('nav button')].find(b=>b.textContent.trim()==='기본').click()");
    await frame();
    await fs.writeFile(path.join(path.dirname(report),'settings-desktop.png'),(await settings.webContents.capturePage()).toPNG());
    checks.push('Custom image alignment edit preserves the original skin');
    ok=true;
    await fs.writeFile(report,JSON.stringify({ok,checks,inputStatus:state().inputStatus,notes:['Synthetic events verify app integration; OS permission approval and real global keyboard capture are not automated.','Physical mouse dragging and startup login are separate OS acceptance checks.']},null,2));
    console.log(JSON.stringify({ok,checks,inputStatus:state().inputStatus,report},null,2));
  }catch(error){
    await fs.mkdir(path.dirname(report),{recursive:true});
    await fs.writeFile(report,JSON.stringify({ok:false,checks,error:String(error)},null,2));
    await fs.writeFile(path.join(path.dirname(report),'desktop-failure.png'),(await settings.webContents.capturePage()).toPNG()).catch(()=>{});
    console.error(error);
  }
  return ok;
}
