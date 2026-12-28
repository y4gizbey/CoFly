const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coflyNative', {
  getHostInfo: () => ipcRenderer.invoke('cofly:get-host-info'),
  installCommunityAuto: () => ipcRenderer.invoke('cofly:install-community-auto'),
  installCommunityPick: () => ipcRenderer.invoke('cofly:install-community-pick'),
  openCommunityFolder: (folderPath) => ipcRenderer.invoke('cofly:open-community-folder', folderPath),
  fetchSimBrief: (pilotInput) => ipcRenderer.invoke('cofly:fetch-simbrief', pilotInput),

  // Renderer -> SimConnect
  applyThrottle: (payload) => ipcRenderer.send('cofly:sim-apply-throttle', payload),
  applySimVar: (varName, value) => ipcRenderer.send('cofly:sim-apply-var', { varName, value }),
  applyInputEvent: (name, value) => ipcRenderer.send('cofly:sim-apply-input-event', { name, value }),
  applyRadios: (radios) => ipcRenderer.send('cofly:sim-apply-radios', radios),
  triggerMcduKey: (keyName) => ipcRenderer.send('cofly:sim-mcdu-key', keyName),
  applySeat: (seat) => ipcRenderer.send('cofly:sim-apply-seat', seat),
  setCrewVisibility: (twoCrew) => ipcRenderer.send('cofly:sim-crew-visibility', twoCrew),
  updateRemoteAvatar: (avatar) => ipcRenderer.send('cofly:sim-remote-avatar', avatar),
  setFreeze: (shouldFreeze) => ipcRenderer.send('cofly:sim-set-freeze', shouldFreeze),
  applyPosition: (telemetry) => ipcRenderer.send('cofly:sim-apply-pos', telemetry),

  // SimConnect -> Renderer abonelikleri
  onSimStatus: (cb) => {
    const fn = (_, data) => cb(data);
    ipcRenderer.on('cofly:sim-status', fn);
    return () => ipcRenderer.removeListener('cofly:sim-status', fn);
  },
  onSimTelemetry: (cb) => {
    const fn = (_, data) => cb(data);
    ipcRenderer.on('cofly:sim-telemetry', fn);
    return () => ipcRenderer.removeListener('cofly:sim-telemetry', fn);
  },
  onSimThrottle: (cb) => {
    const fn = (_, data) => cb(data);
    ipcRenderer.on('cofly:sim-throttle', fn);
    return () => ipcRenderer.removeListener('cofly:sim-throttle', fn);
  },
  onSimVar: (cb) => {
    const fn = (_, data) => cb(data);
    ipcRenderer.on('cofly:sim-var', fn);
    return () => ipcRenderer.removeListener('cofly:sim-var', fn);
  },
  onSimInputEvent: (cb) => {
    const fn = (_, data) => cb(data);
    ipcRenderer.on('cofly:sim-input-event', fn);
    return () => ipcRenderer.removeListener('cofly:sim-input-event', fn);
  },
  onSimRadios: (cb) => {
    const fn = (_, data) => cb(data);
    ipcRenderer.on('cofly:sim-radios', fn);
    return () => ipcRenderer.removeListener('cofly:sim-radios', fn);
  },
  onSimWalkaround: (cb) => {
    const fn = (_, data) => cb(data);
    ipcRenderer.on('cofly:sim-walkaround', fn);
    return () => ipcRenderer.removeListener('cofly:sim-walkaround', fn);
  },
});
