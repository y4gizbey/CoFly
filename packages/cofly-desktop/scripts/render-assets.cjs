// Uygulama simgesini ve kurulum görsellerini tek kaynaktan üretir: npx electron scripts/render-assets.cjs
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { app, BrowserWindow } = require('electron');

const mark = (size, x, y, light) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 28 28" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14a11 11 0 0 1 22 0" stroke="#e0a03c"/><path d="M2 18h9l3 4 3-4h9" stroke="${light ? '#121b23' : '#edf1f4'}"/></svg>`;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="96" fill="#121b23"/>${mark(368, 72, 72)}</svg>`;
const sidebar = `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#17242f"/><stop offset=".62" stop-color="#3a4d5d"/><stop offset="1" stop-color="#111b24"/></linearGradient></defs><rect width="164" height="314" fill="url(#s)"/>
<path fill="#22313d" d="M0 214 L30 190 L52 204 L88 168 L118 196 L140 182 L164 202 V314 H0Z"/><path fill="#111b24" d="M0 256 L44 232 L80 250 L122 226 L164 248 V314 H0Z"/>${mark(54, 55, 70)}<text x="82" y="152" fill="#edf1f4" text-anchor="middle" font-family="Segoe UI" font-weight="600" font-size="22">CoFly</text></svg>`;
const header = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57"><rect width="150" height="57" fill="#fff"/>${mark(34, 104, 11, true)}</svg>`;

function bmp(image) {
  const { width, height } = image.getSize();
  const bgra = image.toBitmap();
  const stride = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + stride * height);
  out.write('BM');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) bgra.copy(out, 54 + (height - 1 - y) * stride + x * 3, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return out;
}
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const shoot = async (svg, width, height) => {
    const win = new BrowserWindow({ width, height, useContentSize: true, frame: false, transparent: true, show: false, webPreferences: { offscreen: true } });
    await win.loadURL(`data:text/html,${encodeURIComponent(`<style>*{margin:0;overflow:hidden}svg{display:block}</style>${svg}`)}`);
    await new Promise((r) => setTimeout(r, 300));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
    win.destroy();
    return image;
  };
  const out = (name) => join(__dirname, '..', 'build', name);
  writeFileSync(out('icon.png'), (await shoot(icon, 512, 512)).toPNG());
  writeFileSync(out('installerSidebar.bmp'), bmp(await shoot(sidebar, 164, 314)));
  writeFileSync(out('installerHeader.bmp'), bmp(await shoot(header, 150, 57)));
  app.quit();
});
app.on('window-all-closed', () => {});
