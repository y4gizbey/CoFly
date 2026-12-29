import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { CoFlyApi } from '../shared/api.js';

const call = (name: string) => (...args: unknown[]) => ipcRenderer.invoke('call', name, args);
const listen = <A extends unknown[]>(channel: string) => (listener: (...args: A) => void) => {
  const handler = (_: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as A));
  ipcRenderer.on(channel, handler);
  return () => { ipcRenderer.off(channel, handler); };
};
const METHODS = ['getState', 'createSession', 'joinSession', 'leaveSession', 'transfer', 'resync', 'setSeat', 'importSimBrief', 'typeIntoMcdu', 'cancelMcdu',
  'updateSettings', 'pickSimFolder', 'getEvents', 'getCatalog', 'getPerformance', 'exportDiagnostics', 'copyText', 'clearError', 'setClearance', 'checkUpdate', 'downloadUpdate',
  'cancelUpdate', 'installUpdate'] as const;

contextBridge.exposeInMainWorld('cofly', {
  ...Object.fromEntries(METHODS.map((m) => [m, call(m)])),
  onState: listen('state'), onVoice: listen('voice'), onPushToTalk: listen('ptt'),
  sendVoice: (frame: Uint8Array) => ipcRenderer.send('voice', frame),
} as unknown as CoFlyApi);
