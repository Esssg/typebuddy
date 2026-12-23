import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, powerMonitor, protocol, screen, shell, Tray } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AppStore } from './store';
import { InputService } from './input-service';
import { DEFAULT_SETTINGS, KEY_DEFINITIONS } from '../shared/defaults';
import { ALLOWED_SLOTS, numberIn, record, settingsPatch, validSlot } from './validation';
import type { ActionResult, AppSettings, AppState, InputEvent, InputStatus, RigPatch, AssetTransform } from '../shared/types';
import { TRAY_ICON } from './tray-icon';

protocol.registerSchemesAsPrivileged([{ scheme: 'typebuddy-asset', privileges: { standard:true, secure:true, supportFetchAPI:true, corsEnabled:true, stream:true } }]);
const projectRoot = app.getAppPath();
if (!app.isPackaged || process.env.TYPEBUDDY_USER_DATA) {
  const dataRoot = process.env.TYPEBUDDY_USER_DATA || path.join(projectRoot,'.cache','user-data');
  app.setPath('userData',dataRoot);
  app.setPath('sessionData',path.join(dataRoot,'session'));
  app.setAppLogsPath(path.join(dataRoot,'logs'));
}
let pet: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let store: AppStore;
let input: InputService;
let inputStatus: InputStatus = { state:'starting',message:'입력 감지를 준비하고 있어요.' };
let dragging: Electron.Rectangle | null = null;
let interactive = false;
let menuOpen = false;
let quitting = false;
let pointerTimer: ReturnType<typeof setInterval> | undefined;
let positionTimer: ReturnType<typeof setTimeout> | undefined;
let stateRevision=0;
let previousPointer='';
let lastCursorPoint:Electron.Point|null=null;
const runtimePath = (...parts:string[]) => app.isPackaged ? path.join(process.resourcesPath,...parts) : path.join(projectRoot,...parts);
const assetRoot = app.isPackaged ? runtimePath('default-skin') : runtimePath('parts_image');
const appHTML = path.join(__dirname,'..','renderer','index.html');
const boundsContain = (r:Electron.Rectangle,p:Electron.Point) => p.x>=r.x&&p.y>=r.y&&p.x<r.x+r.width&&p.y<r.y+r.height;

function loginStatus(): AppState['loginStatus'] {
  if (process.platform!=='darwin'&&process.platform!=='win32') return 'disabled';
  const item=app.getLoginItemSettings();
  if(item.status==='requires-approval')return 'requires-approval';
  return item.openAtLogin?'enabled':'disabled';
}
function state():AppState {
  return { revision:++stateRevision,settings:{...store.settings},skin:store.current(),skins:store.list(),inputStatus,
    platform:process.platform==='darwin'?'darwin':process.platform==='win32'?'win32':'linux',version:app.getVersion(),loginStatus:loginStatus() };
}
function broadcast():AppState {
  const current=state();
  for(const win of [pet,settingsWindow])if(win&&!win.isDestroyed())win.webContents.send('typebuddy:state',current);
  refreshTray();
  return current;
}
function sendInput(event:InputEvent,source:'native'|'settings'='native'):void {
  if(!pet||pet.isDestroyed())return;
  if(event.type!=='reset'&&(dragging||menuOpen||(source==='native'&&settingsWindow?.isFocused())))return;
  if((event.type==='button'&&event.phase==='down')||event.type==='wheel'){
    const cursor=screen.getCursorScreenPoint();
    if(interactive&&boundsContain(pet.getBounds(),cursor))return;
  }
  pet.webContents.send('typebuddy:input',event);
}
function clearInput():void { sendInput({type:'reset',preservePose:true}); }
function allowedSender(event:Electron.IpcMainInvokeEvent | Electron.IpcMainEvent):boolean {
  return [pet,settingsWindow].some(win=>win&&!win.isDestroyed()&&win.webContents.id===event.sender.id)&&!event.senderFrame?.isDestroyed();
}
function secureWindow(win:BrowserWindow):void {
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.on('will-attach-webview',event=>event.preventDefault());
}
function windowSize():number {
  const work=screen.getDisplayMatching(pet?.getBounds()??screen.getPrimaryDisplay().workArea).workArea;
  return Math.max(90,Math.min(Math.round(360*store.settings.scale/100),Math.min(work.width,work.height)-12));
}
function insideScreen(r:Electron.Rectangle):Electron.Rectangle {
  const work=screen.getDisplayMatching(r).workArea;
  return {...r,x:Math.round(Math.max(work.x,Math.min(r.x,work.x+work.width-r.width))),y:Math.round(Math.max(work.y,Math.min(r.y,work.y+work.height-r.height)))};
}
function savePositionSoon():void {
  if(positionTimer)clearTimeout(positionTimer);
  positionTimer=setTimeout(()=>{
    if(pet&&!pet.isDestroyed()){const {x,y}=pet.getBounds();void store.savePosition({x,y}).catch(console.error);}
  },250);
}
function applySettings():void {
  if(!pet||pet.isDestroyed())return;
  const old=pet.getBounds(),size=windowSize();
  if(old.width!==size||old.height!==size)pet.setBounds(insideScreen({x:old.x+(old.width-size)/2,y:old.y+old.height-size,width:size,height:size}));
  pet.setAlwaysOnTop(store.settings.alwaysOnTop,'floating');
  if(store.settings.positionLocked)dragging=null;
  clearInput();savePositionSoon();
}
function resetPosition():void {
  if(!pet)return;
  const work=screen.getPrimaryDisplay().workArea;
  const size=Math.max(90,Math.min(Math.round(360*store.settings.scale/100),Math.min(work.width,work.height)-12));
  pet.setBounds({x:Math.round(work.x+work.width-size-28),y:Math.round(work.y+work.height-size-20),width:size,height:size});
  savePositionSoon();
}
function openSettings():void {
  if(settingsWindow&&!settingsWindow.isDestroyed()){
    if(settingsWindow.isMinimized())settingsWindow.restore();settingsWindow.show();settingsWindow.focus();return;
  }
  const display=screen.getPrimaryDisplay().workAreaSize;
  settingsWindow=new BrowserWindow({width:Math.min(1180,display.width),height:Math.min(840,display.height),minWidth:760,minHeight:580,
    title:'TypeBuddy 설정',backgroundColor:'#f6f4f0',show:false,autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true},
  });
  secureWindow(settingsWindow);
  settingsWindow.on('focus',clearInput);
  settingsWindow.on('blur',clearInput);
  settingsWindow.on('closed',()=>{settingsWindow=null;clearInput();});
  settingsWindow.once('ready-to-show',()=>settingsWindow?.show());
  void settingsWindow.loadFile(appHTML,{query:{view:'settings'}});
}
function petMenu():void {
  if(!pet)return;
  clearInput();menuOpen=true;
  Menu.buildFromTemplate([{label:'설정',click:openSettings},{type:'separator'},{label:'종료',click:()=>app.quit()}])
    .popup({window:pet,callback:()=>{menuOpen=false;clearInput();}});
}
function refreshTray():void {
  if(!tray||!store)return;
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'TypeBuddy',enabled:false},{type:'separator'},
    {label:'캐릭터 보이기',click:()=>pet?.showInactive()},
    {label:'설정',click:openSettings},
    {label:store.settings.paused?'반응 재개':'반응 일시정지',click:()=>void updateSettings({paused:!store.settings.paused})},
    {label:'위치 초기화',click:resetPosition},{type:'separator'},
    {label:'종료',click:()=>app.quit()},
  ]));
}
async function updateSettings(raw:unknown):Promise<AppState> {
  const patch=settingsPatch(raw),previous=store.settings.openAtLogin;
  if(patch.openAtLogin!==undefined&&patch.openAtLogin!==previous){
    if(!app.isPackaged&&!process.env.TYPEBUDDY_ALLOW_DEV_LOGIN)throw new Error('자동 실행은 설치된 TypeBuddy 앱에서 설정할 수 있어요. 개발 실행 파일은 등록하지 않습니다.');
    if(process.platform!=='darwin'&&process.platform!=='win32')throw new Error('이 운영체제에서는 자동 실행을 지원하지 않습니다.');
    app.setLoginItemSettings({openAtLogin:patch.openAtLogin});
  }
  try{await store.updateSettings(patch);}catch(error){
    if(patch.openAtLogin!==undefined&&patch.openAtLogin!==previous&&app.isPackaged)app.setLoginItemSettings({openAtLogin:previous});throw error;
  }
  applySettings();
  return broadcast();
}
async function imageDialog(slot:string):Promise<ActionResult> {
  validSlot(slot);
  const picked=await dialog.showOpenDialog(settingsWindow??pet!,{title:'이미지 선택',properties:['openFile'],filters:[{name:'PNG 이미지',extensions:['png']}]});
  if(picked.canceled||!picked.filePaths[0])return {ok:true,cancelled:true};
  const stats=await fs.stat(picked.filePaths[0]);if(stats.size>8*1024*1024)throw new Error('8MB 이하의 PNG 이미지를 선택해 주세요.');
  await store.setAsset(slot,await fs.readFile(picked.filePaths[0]));broadcast();return {ok:true,message:'이미지를 등록했습니다.'};
}
async function importImages():Promise<ActionResult> {
  const picked=await dialog.showOpenDialog(settingsWindow??pet!,{title:'이미지 일괄 등록',properties:['openFile','multiSelections'],filters:[{name:'PNG 이미지',extensions:['png']}]});
  if(picked.canceled)return {ok:true,cancelled:true};
  if(picked.filePaths.length>160)throw new Error('한 번에 최대 160장을 등록할 수 있어요.');
  const buffers:Record<string,Buffer>={};let skipped=0,total=0;
  for(const file of picked.filePaths){
    const slot=path.basename(file).toLowerCase();
    if(!ALLOWED_SLOTS.has(slot)){skipped++;continue;}
    const info=await fs.stat(file);total+=info.size;
    if(info.size>8*1024*1024||total>64*1024*1024)throw new Error('이미지 한 장은 8MB, 전체는 64MB 이하로 등록해 주세요.');
    buffers[slot]=await fs.readFile(file);
  }
  if(!Object.keys(buffers).length)return {ok:false,message:'연결할 파일명이 없습니다. 이미지 목록에서 각 항목에 직접 등록해 주세요.'};
  await store.setAssets(buffers);broadcast();return {ok:true,message:`${Object.keys(buffers).length}장을 등록했습니다.${skipped?` 이름이 맞지 않는 ${skipped}장은 제외했습니다.`:''}`};
}
async function importSkin():Promise<ActionResult> {
  const picked=await dialog.showOpenDialog(settingsWindow??pet!,{title:'스킨 가져오기',properties:['openFile'],filters:[{name:'TypeBuddy 스킨',extensions:['typebuddy','json']}]});
  if(picked.canceled||!picked.filePaths[0])return {ok:true,cancelled:true};
  if((await fs.stat(picked.filePaths[0])).size>64*1024*1024)throw new Error('64MB 이하의 스킨 파일을 선택해 주세요.');
  await store.importPackage(await fs.readFile(picked.filePaths[0]));clearInput();broadcast();return {ok:true,message:'스킨을 가져왔습니다.'};
}
async function exportData(checklist=false):Promise<ActionResult> {
  const filename=store.current().name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')||'TypeBuddy';
  const picked=await dialog.showSaveDialog(settingsWindow??pet!,{title:checklist?'이미지 목록 내보내기':'스킨 내보내기',defaultPath:filename+(checklist?'-이미지목록.txt':'.typebuddy'),filters:[{name:checklist?'텍스트':'TypeBuddy 스킨',extensions:checklist?['txt']:['typebuddy']}]});
  if(picked.canceled||!picked.filePath)return {ok:true,cancelled:true};
  await fs.writeFile(picked.filePath,checklist?store.checklist():await store.exportPackage());
  return {ok:true,message:checklist?'필요한 이미지 목록을 저장했습니다.':'이미지와 설정을 묶어 스킨을 저장했습니다.'};
}
async function request(method:string,args:unknown[]):Promise<unknown> {
  switch(method){
    case 'getState':return state();
    case 'updateSettings':return updateSettings(args[0]);
    case 'openSettings':openSettings();return;
    case 'showPetMenu':petMenu();return;
    case 'dragStart':if(pet&&!store.settings.positionLocked){dragging=pet.getBounds();pet.setIgnoreMouseEvents(false);clearInput();}return;
    case 'dragEnd':dragging=null;clearInput();savePositionSoon();return;
    case 'resetPosition':resetPosition();return;
    case 'pickAsset':return imageDialog(validSlot(args[0]));
    case 'importAssets':return importImages();
    case 'clearAsset':await store.clearAsset(validSlot(args[0]));broadcast();return {ok:true,message:'등록 이미지를 제거했습니다.'};
    case 'patchAsset':await store.patchAsset(validSlot(args[0]),record(args[1]) as Partial<AssetTransform>);return broadcast();
    case 'patchRig':await store.patchRig(record(args[0]) as RigPatch);return broadcast();
    case 'createSkin':await store.createSkin(String(args[0]??''));clearInput();return broadcast();
    case 'duplicateSkin':await store.duplicateSkin(String(args[0]??''));clearInput();return broadcast();
    case 'renameSkin':await store.renameSkin(String(args[0]??''));return broadcast();
    case 'selectSkin':await store.updateSettings({skinId:String(args[0])});clearInput();return broadcast();
    case 'importSkin':return importSkin();
    case 'exportSkin':return exportData();
    case 'exportChecklist':return exportData(true);
    case 'permission':{
      if(args[0]==='request')return input.requestPermission();
      if(args[0]==='retry'){input.retry();return {ok:true,message:'입력 감지를 다시 연결하고 있어요.'};}
      if(args[0]==='settings'&&process.platform==='darwin'){await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent');return {ok:true};}
      return {ok:false,message:'권한 설정은 macOS에서 열 수 있습니다.'};
    }
    case 'resetSettings':{
      const section=args[0];if(!['basic','input','all'].includes(String(section)))throw new Error('초기화 분류가 올바르지 않습니다.');
      const basic=['scale','shake','shakeOnKey','shakeOnClick','alwaysOnTop','positionLocked','openAtLogin','paused'];
      const keys=section==='all'?Object.keys(DEFAULT_SETTINGS).filter(k=>k!=='skinId'):section==='basic'?basic:Object.keys(DEFAULT_SETTINGS).filter(k=>!basic.includes(k)&&k!=='skinId');
      const patch:Record<string,unknown>={};for(const key of keys)patch[key]=DEFAULT_SETTINGS[key as keyof AppSettings];
      return updateSettings(patch);
    }
    case 'checkUpdate':return {ok:false,message:`현재 버전은 ${app.getVersion()}입니다. 업데이트 배포 주소는 아직 연결되지 않았습니다.`};
    case 'quit':app.quit();return;
    default:throw new Error('지원하지 않는 작업입니다.');
  }
}

async function setup():Promise<void> {
  const firstLaunch=!(await fs.stat(path.join(app.getPath('userData'),'settings.json')).catch(()=>null));
  store=new AppStore(app.getPath('userData'),assetRoot);await store.init();
  if(firstLaunch)await store.updateSettings({});
  protocol.handle('typebuddy-asset',async request=>{
    const url=new URL(request.url);
    const parts=url.pathname.split('/').filter(Boolean);
    if(request.method!=='GET'||url.hostname!=='skin'||parts.length!==2)return new Response('Not found',{status:404});
    const file=store.resolveAsset(parts[0],parts[1]);if(!file)return new Response('Not found',{status:404});
    const resource=await net.fetch(pathToFileURL(file).toString());
    return new Response(resource.body,{status:resource.status,headers:{'Content-Type':'image/png','Access-Control-Allow-Origin':'*','Cache-Control':'no-cache'}});
  });
  pet=new BrowserWindow({width:360,height:360,frame:false,transparent:true,resizable:false,hasShadow:false,acceptFirstMouse:true,
    show:false,focusable:false,skipTaskbar:true,alwaysOnTop:store.settings.alwaysOnTop,
    ...(process.platform==='darwin'?{type:'panel' as const}:{}),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true},
  });
  secureWindow(pet);pet.setIgnoreMouseEvents(true,{forward:true});
  pet.webContents.on('did-finish-load',()=>{previousPointer='';});
  if(process.platform==='darwin')pet.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true});
  const size=windowSize();
  if(store.position)pet.setBounds(insideScreen({...store.position,width:size,height:size}));else resetPosition();
  pet.once('ready-to-show',()=>pet?.showInactive());
  pet.on('closed',()=>{pet=null;if(!quitting)app.quit();});
  pet.on('move',()=>{if(!dragging)savePositionSoon();});
  void pet.loadFile(appHTML,{query:{view:'pet'}});
  const icon = nativeImage.createFromDataURL(TRAY_ICON).resize({width:22,height:22});
  if(icon.isEmpty())throw new Error('앱 아이콘을 만들지 못했습니다.');
  if(process.platform==='darwin')icon.setTemplateImage(true);
  tray=new Tray(icon);tray.setToolTip('TypeBuddy');tray.on('double-click',openSettings);refreshTray();
  Menu.setApplicationMenu(Menu.buildFromTemplate(process.platform==='darwin'?[{label:'TypeBuddy',submenu:[{label:'설정',click:openSettings},{role:'quit'}]},{role:'editMenu'}]:[{role:'editMenu'}]));
  input=new InputService({executablePath:app.isPackaged?runtimePath('native',`typebuddy-input${process.platform==='win32'?'.exe':''}`):runtimePath('native','bin',`typebuddy-input${process.platform==='win32'?'.exe':''}`),onEvent:sendInput,onStatus:status=>{inputStatus=status;broadcast();}});
  ipcMain.handle('typebuddy:request',async(event,method,...args)=>{
    if(!allowedSender(event)||typeof method!=='string')throw new Error('허용되지 않은 요청입니다.');
    try{return await request(method,args);}catch(error){throw new Error(error instanceof Error?error.message:'작업을 완료하지 못했습니다.');}
  });
  ipcMain.on('typebuddy:settings-key',(event,raw:unknown)=>{
    // The focused settings renderer owns these local events. Native keyboard
    // events are suppressed there to avoid delivering the same press twice.
    if(!settingsWindow||settingsWindow.isDestroyed()||event.sender.id!==settingsWindow.webContents.id||!settingsWindow.isFocused()||event.senderFrame?.isDestroyed())return;
    if(!raw||typeof raw!=='object')return;
    const value=raw as Record<string,unknown>;
    if(value.type!=='key'||typeof value.code!=='string'||!KEY_DEFINITIONS.some(key=>key.code===value.code)||(value.phase!=='down'&&value.phase!=='up'))return;
    sendInput({type:'key',code:value.code,phase:value.phase,repeat:value.repeat===true},'settings');
  });
  ipcMain.on('typebuddy:interactive',(event,value)=>{
    if(!pet||event.sender.id!==pet.webContents.id||typeof value!=='boolean')return;
    interactive=value;pet.setIgnoreMouseEvents(dragging?false:!value,{forward:true});
  });
  ipcMain.on('typebuddy:drag',(event,raw)=>{
    if(!pet||!dragging||store.settings.positionLocked||event.sender.id!==pet.webContents.id)return;
    try{const p=record(raw),x=numberIn(p.x,-100000,100000),y=numberIn(p.y,-100000,100000);pet.setBounds(insideScreen({...dragging,x:Math.round(dragging.x+x),y:Math.round(dragging.y+y)}));}catch{/* Ignore invalid one-way coordinates. */}
  });
  pointerTimer=setInterval(()=>{
    if(!pet||pet.isDestroyed()||!pet.isVisible())return;
    const cursor=screen.getCursorScreenPoint(),bounds=pet.getBounds();
    const physicalMove=lastCursorPoint!==null&&Math.hypot(cursor.x-lastCursorPoint.x,cursor.y-lastCursorPoint.y)>=2;
    if(lastCursorPoint===null||physicalMove)lastCursorPoint=cursor;
    const key=`${cursor.x},${cursor.y},${bounds.x},${bounds.y},${bounds.width},${store.settings.trackingScreen}`;
    if(key===previousPointer&&!dragging)return;previousPointer=key;
    const region=store.settings.trackingScreen==='all'?screen.getAllDisplays().reduce((r,d)=>({x:Math.min(r.x,d.bounds.x),y:Math.min(r.y,d.bounds.y),width:Math.max(r.x+r.width,d.bounds.x+d.bounds.width)-Math.min(r.x,d.bounds.x),height:Math.max(r.y+r.height,d.bounds.y+d.bounds.height)-Math.min(r.y,d.bounds.y)}),screen.getPrimaryDisplay().bounds):screen.getDisplayMatching(bounds).bounds;
    // Pointer updates also drive alpha hit testing while input monitoring is unavailable.
    const moved=physicalMove&&!dragging&&!menuOpen&&!settingsWindow?.isFocused()&&!(interactive&&boundsContain(bounds,cursor));
    pet.webContents.send('typebuddy:input',{type:'pointer',x:Math.max(-1,Math.min(1,(cursor.x-region.x)/region.width*2-1)),y:Math.max(-1,Math.min(1,(cursor.y-region.y)/region.height*2-1)),localX:cursor.x-bounds.x,localY:cursor.y-bounds.y,moved} satisfies InputEvent);
  },33);
  powerMonitor.on('suspend',clearInput);
  powerMonitor.on('lock-screen',clearInput);
  const resume=()=>{clearInput();input.retry();};
  powerMonitor.on('resume',resume);
  powerMonitor.on('unlock-screen',resume);
  screen.on('display-removed',()=>{if(pet){applySettings();pet.setBounds(insideScreen(pet.getBounds()));}});
  screen.on('display-metrics-changed',()=>applySettings());
  input.start();
  if(firstLaunch||process.argv.includes('--settings')||process.env.TYPEBUDDY_SMOKE==='1')openSettings();
  if(process.env.TYPEBUDDY_SMOKE==='1')Object.assign(globalThis,{__typebuddyTest:{get pet(){return pet;},get settingsWindow(){return settingsWindow;},get store(){return store;},state,sendInput,openSettings,resetPosition}});
  if(process.argv.includes('--ui-check')&&process.env.TYPEBUDDY_UI_REPORT&&settingsWindow){
    const {desktopCheck}=await import('./desktop-check');
    const ok=await desktopCheck({pet,settings:settingsWindow,state,sendInput,report:process.env.TYPEBUDDY_UI_REPORT});
    process.exitCode=ok?0:1;app.quit();
  }
}

if(!app.requestSingleInstanceLock())app.quit();else{
  app.on('second-instance',openSettings);
  app.whenReady().then(setup).catch(error=>{console.error(error);dialog.showErrorBox('TypeBuddy를 시작하지 못했습니다.',String(error));app.quit();});
  app.on('activate',()=>{if(store)openSettings();});
  app.on('window-all-closed',()=>{});
  app.on('before-quit',event=>{
    if(quitting)return;
    event.preventDefault();quitting=true;if(pointerTimer)clearInterval(pointerTimer);if(positionTimer)clearTimeout(positionTimer);
    input?.stop();tray?.destroy();tray=null;
    const save=pet&&!pet.isDestroyed()?store.savePosition({x:pet.getBounds().x,y:pet.getBounds().y}):Promise.resolve();
    void save.then(()=>store.flush()).catch(console.error).finally(()=>app.quit());
  });
}
