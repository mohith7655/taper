// Turns assets/icon.svg into icon.png and icon.ico. Run with: npm run icon
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const assets = path.join(import.meta.dirname, '..', 'assets');
const sizes = [16, 24, 32, 48, 64, 128, 256];
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'taper-icon-')));

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(assets, 'icon.svg'));
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<title>icon</title>');
  const urls = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,${svg.toString('base64')}';
    await img.decode();
    return ${JSON.stringify(sizes)}.map((n) => {
      const c = Object.assign(document.createElement('canvas'), { width: n, height: n });
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, n, n);
      return c.toDataURL('image/png');
    });
  })()`);
  const pngs = urls.map((u) => Buffer.from(u.split(',')[1], 'base64'));
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((png, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(sizes[i] % 256, at);
    head.writeUInt8(sizes[i] % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  fs.writeFileSync(path.join(assets, 'icon.ico'), Buffer.concat([head, ...pngs]));
  fs.writeFileSync(path.join(assets, 'icon.png'), pngs.at(-1));
  app.quit();
});
