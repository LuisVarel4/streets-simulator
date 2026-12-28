/**
 * Smaller copies of the landing pictures for phones (public/img/small/), and the site icon in the formats search engines and older browsers ask for.
 * Run it after changing a picture or public/favicon.svg. Usage: node scripts/build-sizes.ts
 */
import fs from 'node:fs';
import sharp from 'sharp';
import { SMALL } from '../src/site.ts';

fs.mkdirSync('public/img/small', { recursive: true });
for (const f of fs.readdirSync('public/img').filter((x) => x.endsWith('.webp'))) {
  const { width, size } = await sharp(`public/img/${f}`).resize(SMALL[f.slice(0, -5)] ?? SMALL.other).webp({ quality: 74, effort: 6 }).toFile(`public/img/small/${f}`);
  console.log(f, `${(fs.statSync(`public/img/${f}`).size / 1024).toFixed(0)} KB`, `→ ${width} px, ${(size / 1024).toFixed(0)} KB`);
}

const icon = (px: number) => sharp('public/favicon.svg', { density: (72 * px) / 32 }).resize(px, px).png().toBuffer();
fs.writeFileSync('public/favicon-96.png', await icon(96));
// an .ico is a list of 16-byte entries followed by the pictures, which may be PNG
const sizes = [32, 48], pngs = await Promise.all(sizes.map(icon)), head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((px, i) => { const o = 6 + 16 * i; head.writeUInt8(px, o); head.writeUInt8(px, o + 1); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pngs[i].length; });
fs.writeFileSync('public/favicon.ico', Buffer.concat([head, ...pngs]));
