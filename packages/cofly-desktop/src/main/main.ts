import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BrowserWindow, app, clipboard, dialog, ipcMain, net, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { releaseNativeNetwork } from '@cofly/engine';
import { SPONSOR_URL } from '../shared/api.js';
import { Controller } from './controller.js';
import { PROTOCOL_MAJOR, PROTOCOL_MINOR } from '@cofly/protocol';
import { SettingsStore } from './settings.js';
import { Updater } from './updater.js';

const MAX_VOICE_FRAME = 1200;
const mock = !app.isPackaged && process.argv.includes('--mock');

// Aynı bilgisayarda iki kopya aynı uçağı iki kez eşitlerdi; yalnızca sahte uçakla çift örnek açılabilir.
if (!mock && !app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start);

function start(): void {
  const store = new SettingsStore(join(app.getPath('userData'), 'settings.json'));
  const updater: Updater = new Updater({
    version: app.getVersion(), protocol: `${PROTOCOL_MAJOR}.${PROTOCOL_MINOR}`, dir: join(app.getPath('userData'), 'updates'), executable: process.execPath,
    // Electron'un ağ katmanı Windows'taki vekil sunucu ayarını kullanır.
    fetch: (url, init) => net.fetch(url, { ...init, credentials: 'omit', cache: 'no-store' }), onChange: () => controller.onChange(),
  });
  const controller: Controller = new Controller(store, { version: app.getVersion(), systemLanguage: app.getLocale().startsWith('tr') ? 'tr' : 'en', mock }, updater);
  if (app.isPackaged) {
    updater.recover();
    void updater.check(true);
  }
  const window = createWindow(() => updater.state.page);
  const isOurs = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => e.sender === window.webContents && e.senderFrame === window.webContents.mainFrame;

  // ---- Durum gönderimi: değişiklikler birleştirilir, pencere görünmüyorsa hiç gönderilmez ----
  let queued: NodeJS.Timeout | null = null;
  let stale = false;
  const visible = (): boolean => !window.isDestroyed() && window.isVisible() && !window.isMinimized();
  const push = (): void => {
    if (queued) return;
    if (!visible()) {
      stale = true;
      return;
    }
    queued = setTimeout(() => {
      queued = null;
      if (visible()) window.webContents.send('state', controller.state);
      else stale = true;
    }, 1000 / store.current.uiRate);
  };
  const refresh = (): void => {
    if (stale) window.webContents.send('state', controller.state);
    stale = false;
  };
  window.on('restore', refresh);
  window.on('show', refresh);
  controller.onChange = push;
  // Gecikme ve kayıp gibi kendiliğinden değişen göstergeler için oturum açıkken seyrek yenileme.
  const pulse = setInterval(() => { if (controller.engine.state.status !== 'idle') push(); }, 1000);

  controller.engine.onVoice = (from, frame) => { if (!window.isDestroyed()) window.webContents.send('voice', from, frame); };
  controller.onPushToTalk = (down) => { if (!window.isDestroyed()) window.webContents.send('ptt', down); };
  ipcMain.on('voice', (event, frame: unknown) => {
    if (isOurs(event) && frame instanceof Uint8Array && frame.length > 0 && frame.length <= MAX_VOICE_FRAME) controller.engine.sendVoice(frame);
  });

  const methods: Record<string, (...args: unknown[]) => unknown> = {
    getState: () => controller.state,
    createSession: () => controller.createSession(),
    joinSession: (code) => controller.joinSession(code),
    leaveSession: () => controller.leaveSession(),
    transfer: (action, to) => controller.transfer(action, to),
    resync: () => controller.resync(),
    setSeat: (seat) => controller.setSeat(seat),
    setClearance: (field, value) => controller.setClearance(field, value),
    checkUpdate: () => controller.checkUpdate(),
    downloadUpdate: () => (app.isPackaged ? controller.downloadUpdate() : { ok: false, code: 'update.notPackaged' }),
    cancelUpdate: () => controller.cancelUpdate(),
    installUpdate: () => controller.installUpdate(),
    importSimBrief: () => controller.importSimBrief(),
    typeIntoMcdu: () => controller.typeIntoMcdu(),
    cancelMcdu: () => controller.cancelMcdu(),
    updateSettings: (patch) => controller.updateSettings(patch),
    getEvents: () => controller.engine.events(),
    getCatalog: () => controller.catalog,
    getPerformance: () => {
      const metrics = app.getAppMetrics();
      return {
        cpuPercent: metrics.reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0),
        memoryMb: metrics.reduce((sum, m) => sum + (m.memory.privateBytes ?? m.memory.workingSetSize), 0) / 1024, uptimeSeconds: process.uptime(),
      };
    },
    clearError: () => {
      controller.engine.clearError();
      return { ok: true, value: null };
    },
    copyText: (text) => {
      if (typeof text !== 'string' || text.length > 1000) return { ok: false, code: 'request.invalid' };
      clipboard.writeText(text);
      return { ok: true, value: null };
    },
    pickSimFolder: async () => {
      const picked = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
      if (picked.canceled) return { ok: true, value: null };
      const result = controller.updateSettings({ simPath: picked.filePaths[0] });
      return result.ok ? { ok: true, value: picked.filePaths[0] } : result;
    },
    exportDiagnostics: async () => {
      const target = await dialog.showSaveDialog(window, { defaultPath: 'cofly-diagnostics.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (target.canceled || !target.filePath) return { ok: true, value: null };
      try {
        await writeFile(target.filePath, controller.report, 'utf8');
        return { ok: true, value: target.filePath };
      } catch {
        return { ok: false, code: 'file.writeFailed' };
      }
    },
  };
  ipcMain.handle('call', async (event, name: unknown, args: unknown) => {
    if (!isOurs(event) || typeof name !== 'string' || !Object.hasOwn(methods, name) || !Array.isArray(args)) return { ok: false, code: 'request.invalid' };
    return methods[name](...args);
  });

  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  let disposed = false;
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (disposed) return;
    // Uçağın dondurulmuş kalmaması ve diğer pilota ayrıldığının bildirilmesi için kısa süre tanınır.
    event.preventDefault();
    disposed = true;
    clearInterval(pulse);
    if (queued) clearTimeout(queued);
    controller.dispose();
    setTimeout(() => void releaseNativeNetwork().catch(() => {}).finally(() => app.exit(0)), 500);
  });
}

function createWindow(releasePage: () => string | null): BrowserWindow {
  const ui = join(import.meta.dirname, 'ui', 'index.html');
  const window = new BrowserWindow({
    width: 1200, height: 780, minWidth: 420, minHeight: 560, show: false, backgroundColor: '#0c1218', title: 'CoFly',
    // Kurulu uygulama ikonu CoFly.exe'den alır; kaynaktan çalışırken Electron'unki görünmesin.
    ...(app.isPackaged ? {} : { icon: join(import.meta.dirname, '../build/icon.png') }),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#c9d2da', height: 48 },
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      // Pencere arkadayken de intercom sesi kesilmemeli.
      backgroundThrottling: false, spellcheck: false,
    },
  });
  window.removeMenu();
  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === SPONSOR_URL || url === releasePage()) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  const allowed = new Set(['media', 'speaker-selection']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  void window.loadFile(ui);
  return window;
}
