// Scene and backup files. Everything read from a file is checked here before it is used.
import { sanitize } from './pose.js';
import { cleanCamera } from './camera.js';
import { MAX_PLAYERS, clampPlace } from './cast.js';
import { BACKGROUNDS, DEFAULT_LOOK } from './presets.js';
import { LIMIT } from './saved.js';
import { ITEMS } from './props.js';
import { cleanWorld } from './world.js';

export const VERSION = 1;
export const MAX_FILE = 20 * 1024 * 1024;

// the range of every lighting slider (a test keeps these equal to the controls)
export const RANGES = {
  brightness: [50, 180], direction: [-180, 180], height: [-60, 85], strength: [0, 200], glow: [0, 100], ambient: [0, 200], soft: [0, 300],
  rimLeftPower: [0, 250], rimRightPower: [0, 250], extraDirection: [-180, 180], extraHeight: [-60, 85], extraStrength: [0, 200],
  grade: [0, 100], saturation: [0, 160], grain: [0, 100], vignette: [0, 100],
};

const within = (v, [min, max], fallback) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const isColor = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const text = (v, fallback) => (typeof v === 'string' && v.trim() ? v.slice(0, 30) : fallback);
// only pictures stored inside the file: a file can never make the app fetch an address
const isImage = (v, types, limit) => typeof v === 'string' && v.length <= limit
  && new RegExp(`^data:image/(${types});base64,[A-Za-z0-9+/]+={0,2}$`).test(v);

export const ITEM_RANGES = { turn: [-180, 180], slide: [-8, 8], size: [40, 220] };
export const CAPE_RANGES = { lift: [0, 100], spread: [0, 90] };
const PICTURE_LIMIT = 200_000;

function cleanItem(item) {
  if (!item) return null;
  const custom = item.type === 'custom';
  if (custom ? !isImage(item.png, 'png', PICTURE_LIMIT) : !Object.hasOwn(ITEMS, item.type)) return null;
  return {
    type: item.type,
    ...(custom ? { png: item.png } : {}),
    turn: within(item.turn, ITEM_RANGES.turn, 0),
    slide: within(item.slide, ITEM_RANGES.slide, 0),
    size: within(item.size, ITEM_RANGES.size, 100),
  };
}

/** The optional things a player wears or holds; anything odd is dropped. */
export function cleanGear(p) {
  const cape = p?.cape;
  return {
    items: { r: cleanItem(p?.items?.r), l: cleanItem(p?.items?.l) },
    cape: cape && isImage(cape.png, 'png', PICTURE_LIMIT) ? {
      png: cape.png, mode: cape.mode === 'elytra' ? 'elytra' : 'cape',
      lift: within(cape.lift, CAPE_RANGES.lift, 12), spread: within(cape.spread, CAPE_RANGES.spread, 30),
    } : null,
  };
}

function cleanLights(l) {
  const out = {};
  for (const [key, fallback] of Object.entries(DEFAULT_LOOK)) {
    const v = l?.[key];
    if (key in RANGES) out[key] = within(v, RANGES[key], fallback);
    else if (key === 'background') out[key] = Object.hasOwn(BACKGROUNDS, v) ? v : fallback;
    else if (typeof fallback === 'boolean') out[key] = typeof v === 'boolean' ? v : fallback;
    else out[key] = isColor(v) ? v : fallback;
  }
  return out;
}

function checkType(data, type) {
  if (data?.app !== 'posecraft') throw new Error('That is not a Posecraft file.');
  if (data.type !== type) {
    throw new Error(type === 'scene' ? 'That file is a backup. Use Import backup.' : 'That file is a scene. Use Open scene.');
  }
  if (data.version !== VERSION) throw new Error('That file was made by a different version of Posecraft.');
}

export function parse(string) {
  try { return JSON.parse(string); } catch { throw new Error('That file is damaged and could not be read.'); }
}

/** A complete, safe scene from file or autosave data. Throws when it cannot be trusted. */
export function cleanScene(data) {
  checkType(data, 'scene');
  const bad = () => new Error('That scene file is damaged.');
  const skins = Array.isArray(data.skins) ? data.skins : [];
  if (!Array.isArray(data.players) || !data.players.length || data.players.length > MAX_PLAYERS) throw bad();
  if (skins.length > MAX_PLAYERS || !skins.every(s => isImage(s?.png, 'png', 100_000))) throw bad();
  const players = data.players.map((p, i) => {
    if (!skins[p?.skin]) throw bad();
    return {
      name: text(p.name, `Player ${i + 1}`), skin: p.skin, solid: p.solid !== false, hidden: p.hidden === true,
      pose: sanitize(p.pose),
      ...cleanGear(p),
      ...Object.fromEntries(['x', 'z', 'lift', 'turn', 'size'].map(k => [k, clampPlace(k, Number.isFinite(p[k]) ? p[k] : k === 'size' ? 100 : 0)])),
    };
  });
  const camera = cleanCamera(data.camera);
  if (!camera) throw bad();
  const photo = isImage(data.photo, 'png|jpeg', 12_000_000) ? data.photo : null;
  let background = Object.hasOwn(BACKGROUNDS, data.background) || data.background === 'photo' ? data.background : 'golden';
  if (background === 'photo' && !photo) background = 'golden';
  return {
    app: 'posecraft', type: 'scene', version: VERSION,
    skins: skins.map(s => ({ png: s.png, slim: s.slim === true })),
    players,
    active: Math.round(within(data.active, [0, players.length - 1], 0)),
    lights: cleanLights(data.lights),
    look: typeof data.look === 'string' ? data.look : null,
    background,
    custom: [0, 1].map(i => (isColor(data.custom?.[i]) ? data.custom[i] : BACKGROUNDS.custom.colors[i])),
    photo,
    blur: within(data.blur, [0, 100], 20),
    floor: data.floor !== false,
    world: cleanWorld(data.world),
    camera,
    focus: Array.isArray(data.focus) && data.focus.length === 3 && data.focus.every(Number.isFinite) ? data.focus : null,
    size: [1080, 1440, 2160].includes(data.size) ? data.size : 1440,
  };
}

export const backup = (poses, cameras) => ({ app: 'posecraft', type: 'backup', version: VERSION, poses, cameras });

export function cleanBackup(data) {
  checkType(data, 'backup');
  const list = (items, kind, clean) => (Array.isArray(items) ? items : [])
    .filter(item => typeof item?.name === 'string' && item.name.trim() && item[kind] && typeof item[kind] === 'object')
    .map(item => ({ name: item.name.trim().slice(0, 30), [kind]: clean(item[kind]) }))
    .filter(item => item[kind]);
  return { poses: list(data.poses, 'pose', sanitize), cameras: list(data.cameras, 'camera', cleanCamera) };
}

/** Names in `incoming` that exist already with different contents. */
export function conflicts(existing, incoming) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return incoming.filter(item => existing.some(e => e.name === item.name && !same(e, item))).map(item => item.name);
}

/** Adds `incoming` to `existing`. mode says what to do with a taken name: 'replace', 'both' or 'skip'. */
export function merge(existing, incoming, mode) {
  const list = [...existing];
  const count = { added: 0, replaced: 0, skipped: 0 };
  for (const item of incoming) {
    const at = list.findIndex(e => e.name === item.name);
    if (at >= 0 && JSON.stringify(list[at]) === JSON.stringify(item)) count.skipped++;
    else if (at >= 0 && mode === 'replace') { list[at] = item; count.replaced++; }
    else if ((at >= 0 && mode === 'skip') || list.length >= LIMIT) count.skipped++;
    else {
      let name = item.name;
      for (let n = 2; list.some(e => e.name === name); n++) name = `${item.name.slice(0, 30 - ` (${n})`.length)} (${n})`;
      list.push({ ...item, name });
      count.added++;
    }
  }
  return { list, ...count };
}
