// The players in the scene: where they stand, and the snapshots used by undo. No three.js here.

export const MAX_PLAYERS = 4;

// slider ranges for where a player stands (size is a percentage)
export const PLACE = { x: [-40, 40], z: [-40, 40], lift: [0, 30], turn: [-180, 180], size: [50, 150] };

export const clampPlace = (key, value) => Math.round(Math.min(PLACE[key][1], Math.max(PLACE[key][0], value)));

const SPOTS = [0, 18, -18, 36];

/** An x where a new player does not stand inside another one. */
export function freeSpot(players) {
  return SPOTS.find(x => players.every(p => Math.hypot(p.x - x, p.z) >= 10)) ?? SPOTS.at(-1);
}

export const noGear = () => ({ items: { r: null, l: null }, cape: null });

export function newPlayer(id, values) {
  return { id, name: `Player ${id}`, x: 0, z: 0, lift: 0, turn: 0, size: 100, hidden: false, solid: true, ...noGear(), ...values };
}

// only what describes the scene, never the 3D objects built from it
const FIELDS = ['id', 'name', 'skin', 'solid', 'pose', 'x', 'z', 'lift', 'turn', 'size', 'hidden', 'items', 'cape'];

export const snapshot = players => players.map(p => Object.fromEntries(
  FIELDS.map(k => [k, k !== 'skin' && typeof p[k] === 'object' ? structuredClone(p[k]) : p[k]]),
));

const skinIds = new WeakMap();
let nextSkin = 1;

/** Equal for snapshots that look the same, so undo only records real changes. */
export function signature(shot) {
  return JSON.stringify(shot.map(p => {
    if (!skinIds.has(p.skin)) skinIds.set(p.skin, nextSkin++);
    return { ...p, skin: skinIds.get(p.skin) };
  }));
}

/** The middle of the visible cast and how far it reaches, for aiming lights and shadows. */
export function bounds(players) {
  const shown = players.filter(p => !p.hidden);
  if (!shown.length) return { x: 0, z: 0, radius: 30 };
  const middle = key => (Math.min(...shown.map(p => p[key])) + Math.max(...shown.map(p => p[key]))) / 2;
  const x = middle('x'), z = middle('z');
  const reach = Math.max(...shown.map(p => Math.hypot(p.x - x, p.z - z) + (24 * p.size) / 100 + p.lift / 2));
  return { x, z, radius: Math.max(30, reach) };
}
