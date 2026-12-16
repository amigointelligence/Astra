'use strict';
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
(async () => {
  const assets = path.join(__dirname, '..', 'assets');
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const frames = await Promise.all(sizes.map(size => sharp(path.join(assets, 'Astra.png')).resize(size, size).png().toBuffer()));
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach((frame, i) => {
    const entry = 6 + i * 16;
    header[entry] = sizes[i] === 256 ? 0 : sizes[i]; header[entry + 1] = header[entry];
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(frame.length, entry + 8); header.writeUInt32LE(offset, entry + 12);
    offset += frame.length;
  });
  fs.writeFileSync(path.join(assets, 'Astra.ico'), Buffer.concat([header, ...frames]));
  console.log('Created Astra Windows icon from the original artwork.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
