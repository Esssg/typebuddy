import { contextBridge, ipcRenderer } from 'electron';
import type { TypeBuddyAPI, AppState, InputEvent } from '../shared/types';

const request = (method: string, ...args: unknown[]) => ipcRenderer.invoke('typebuddy:request', method, ...args);
const api: TypeBuddyAPI = {
  getState: () => request('getState'),
  onState: callback => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppState) => callback(state);
    ipcRenderer.on('typebuddy:state', listener);
    return () => { ipcRenderer.removeListener('typebuddy:state', listener); };
  },
  onInput: callback => {
    const listener = (_event: Electron.IpcRendererEvent, event: InputEvent) => callback(event);
    ipcRenderer.on('typebuddy:input', listener);
    return () => { ipcRenderer.removeListener('typebuddy:input', listener); };
  },
  settingsKey: event => ipcRenderer.send('typebuddy:settings-key', event),
  updateSettings: patch => request('updateSettings', patch),
  openSettings: () => request('openSettings'),
  showPetMenu: () => request('showPetMenu'),
  dragStart: () => request('dragStart'),
  dragMove: delta => ipcRenderer.send('typebuddy:drag', delta),
  dragEnd: () => request('dragEnd'),
  setInteractive: value => ipcRenderer.send('typebuddy:interactive', value),
  resetPosition: () => request('resetPosition'),
  pickAsset: slot => request('pickAsset', slot),
  importAssets: () => request('importAssets'),
  clearAsset: slot => request('clearAsset', slot),
  patchAsset: (slot, patch) => request('patchAsset', slot, patch),
  patchRig: patch => request('patchRig', patch),
  createSkin: name => request('createSkin', name),
  duplicateSkin: name => request('duplicateSkin', name),
  renameSkin: name => request('renameSkin', name),
  selectSkin: id => request('selectSkin', id),
  importSkin: () => request('importSkin'),
  exportSkin: () => request('exportSkin'),
  exportChecklist: () => request('exportChecklist'),
  permission: action => request('permission', action),
  resetSettings: section => request('resetSettings', section),
  checkUpdate: () => request('checkUpdate'),
  quit: () => request('quit'),
};
contextBridge.exposeInMainWorld('typebuddy', api);
