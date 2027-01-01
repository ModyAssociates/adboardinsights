import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.resolve(__dirname, '../build');
const svgPath = path.join(buildDir, 'icon.svg');

const SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];

function buildIco(frames) {
  // Multi-resolution Windows ICO using PNG-compressed images
  const count = frames.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, buf } of frames) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += buf.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.buf)]);
}

function buildIcns(entries) {
  const chunks = [];
  let totalSize = 8;

  for (const { type, buf } of entries) {
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.write(type, 0, 4, 'ascii');
    chunkHeader.writeUInt32BE(8 + buf.length, 4);
    chunks.push(chunkHeader, buf);
    totalSize += 8 + buf.length;
  }

  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(totalSize, 4);
  return Buffer.concat([header, ...chunks]);
}

app.whenReady().then(async () => {
  try {
    const svgText = fs.readFileSync(svgPath, 'utf8');
    const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svgText, 'utf8').toString('base64')}`;

    const win = new BrowserWindow({
      width: 256,
      height: 256,
      show: false,
      webPreferences: {
        sandbox: false,
        nodeIntegration: false,
        contextIsolation: true
      }
    });

    await win.loadURL('data:text/html,<!doctype html><html><body></body></html>');

    const rendered = await win.webContents.executeJavaScript(`
      (async () => {
        const img = new Image();
        img.src = ${JSON.stringify(svgDataUrl)};
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
        const out = {};
        for (const s of ${JSON.stringify(SIZES)}) {
          const canvas = document.createElement('canvas');
          canvas.width = s;
          canvas.height = s;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, s, s);
          ctx.drawImage(img, 0, 0, s, s);
          out[s] = canvas.toDataURL('image/png').split(',')[1];
        }
        return out;
      })()
    `);

    win.destroy();

    const bySize = new Map();
    for (const s of SIZES) {
      bySize.set(s, Buffer.from(rendered[s], 'base64'));
    }

    fs.writeFileSync(path.join(buildDir, 'icon.png'), bySize.get(1024));

    const icoBuf = buildIco([
      { size: 16, buf: bySize.get(16) },
      { size: 32, buf: bySize.get(32) },
      { size: 48, buf: bySize.get(48) },
      { size: 64, buf: bySize.get(64) },
      { size: 128, buf: bySize.get(128) },
      { size: 256, buf: bySize.get(256) }
    ]);
    fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuf);

    const icnsBuf = buildIcns([
      { type: 'ic07', buf: bySize.get(128) },
      { type: 'ic08', buf: bySize.get(256) },
      { type: 'ic09', buf: bySize.get(512) },
      { type: 'ic10', buf: bySize.get(1024) }
    ]);
    fs.writeFileSync(path.join(buildDir, 'icon.icns'), icnsBuf);

    process.stdout.write(
      `ICONS_GENERATED | icon.png=${bySize.get(1024).length}B | icon.ico=${icoBuf.length}B | icon.icns=${icnsBuf.length}B\n`
    );
    app.exit(0);
  } catch (err) {
    process.stderr.write(`ICON_GEN_FAILED: ${err?.stack || err}\n`);
    app.exit(1);
  }
});
