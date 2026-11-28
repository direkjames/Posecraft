// Copies the few item textures the app needs out of your own Minecraft jar into src/mc/.
// Those files are Mojang's: src/mc/ is kept out of git, and builds that contain them must stay private.
//   npm run textures                      (uses the 26.3 jar in your .minecraft)
//   npm run textures -- "path\to\x.jar"
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const WANTED = [
  'item/diamond_sword', 'item/diamond_pickaxe', 'item/diamond_axe', 'item/diamond_shovel', 'item/bow',
  'entity/shield/shield_base_nopattern', 'block/torch', 'block/grass_block_top', 'block/grass_block_side',
  'block/grass_block_side_overlay', 'block/dirt', 'block/stone', 'block/sand', 'block/oak_planks', 'block/snow', 'block/netherrack',
  'block/oak_log', 'block/oak_log_top', 'block/oak_leaves', 'block/cobblestone', 'block/campfire_log', 'block/campfire_fire', 'entity/chest/normal',
].map(name => `assets/minecraft/textures/${name}.png`);

const jar = process.argv[2] ?? join(process.env.APPDATA ?? '', '.minecraft/versions/26.3/26.3.jar');
const zip = readFileSync(jar);

// a jar is a zip: its table of contents is at the end
let end = zip.length - 22;
while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
if (end < 0) throw new Error(`${jar} is not a jar file`);

const out = new URL('../src/mc/', import.meta.url);
mkdirSync(out, { recursive: true });
const found = new Set();
let at = zip.readUInt32LE(end + 16);
for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
  const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20);
  const nameLength = zip.readUInt16LE(at + 28), skip = zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  const header = zip.readUInt32LE(at + 42);
  const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
  at += 46 + nameLength + skip;
  if (!WANTED.includes(name)) continue;
  const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
  const data = zip.subarray(start, start + size);
  writeFileSync(new URL(basename(name), out), method === 0 ? data : inflateRawSync(data));
  found.add(name);
}

const missing = WANTED.filter(name => !found.has(name));
if (missing.length) throw new Error(`Not in this jar: ${missing.join(', ')}`);
console.log(`Copied ${found.size} textures to src/mc/`);
