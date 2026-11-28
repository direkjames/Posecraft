// Ready-made scenes. Each one names players, a look and a framing; skins are added when it is applied.
import { PRESETS, DUOS, sanitize } from './pose.js';
import { emptyWorld, newProp } from './world.js';
import { LIGHTS } from './presets.js';
import { MAX_PLAYERS } from './cast.js';

// weapons held low and out to the side, so they never cross the face
const armed = sanitize({
  head: { nod: -4 }, rArm: { out: 38, forward: 5 }, rElbow: { bend: 22 }, lArm: { out: 24, forward: 12 }, lElbow: { bend: 30 },
  rLeg: { out: 12, forward: -8 }, lLeg: { out: 10, forward: 16 }, lKnee: { bend: 14 },
});
// pickaxe out to one side, torch held up and out to the other
const miner = sanitize({
  head: { nod: -4, turn: 8 }, rArm: { out: 45, forward: 20 }, rElbow: { bend: 35 }, lArm: { out: 55, forward: 30 }, lElbow: { bend: 40 },
  rLeg: { out: 12 }, lLeg: { out: 8, forward: 25 }, lKnee: { bend: 25 },
});

const player = (pose, extra = {}) => ({ pose: PRESETS[pose] ?? pose, x: 0, z: 0, turn: 0, items: {}, ...extra });
const item = type => ({ type, turn: 0, slide: 0, size: 100 });
const prop = (type, x, z, turn = 0, size = 100) => ({ ...newProp(type, x, z), turn, size });

const world = ({ ground = 'none', props = [], particles, outline } = {}) => {
  const empty = emptyWorld();
  return { ground, props, particles: { ...empty.particles, ...particles }, outline: { ...empty.outline, ...outline } };
};

// shot is a size from camera.js; pan moves the cast toward one side, as a share of the picture width
const template = (label, values) => ({
  label, shape: '16:9', light: 'golden', background: null, lens: 50, shot: 'full', azimuth: 0, elevation: 4, pan: 0, roll: 0,
  world: world(), ...values,
});

const duo = DUOS['Side by side'];

export const TEMPLATES = {
  profile: template('Profile', { shape: '1:1', lens: 85, shot: 'close', azimuth: -32, elevation: -8, players: [player('Stand')] }),
  thumbnail: template('YouTube thumbnail', {
    light: 'sunset', shot: 'bust', azimuth: -22, elevation: -6, pan: 0.24, players: [player('Point', { turn: 8 })],
    world: world({ outline: { width: 35 } }),
  }),
  versus: template('Versus', {
    light: 'rim', elevation: -8, lens: 50, world: world({ particles: { type: 'sparks', amount: 40, size: 55 } }),
    players: [
      player(armed, { x: -13, turn: 38, items: { r: item('sword') } }),
      player(armed, { x: 13, turn: -38, items: { r: item('sword') } }),
    ],
  }),
  duo: template('Duo', {
    shot: 'full', elevation: 0,
    players: duo.poses.map((pose, i) => player(pose, { x: (i ? 1 : -1) * Math.round(duo.gap / 2), turn: duo.turn[i] })),
  }),
  squad: template('Squad', {
    light: 'softbox', background: 'sky', elevation: -4,
    // the three of them, and a fourth when there is one
    players: [player('Hero'), player('Wave', { x: -19, turn: 14 }), player('Arms crossed', { x: 19, turn: -14 })],
    optional: player('Cheer', { x: 36, z: -6, turn: -20 }),
  }),
  hero: template('Hero', {
    light: 'goldenhour', background: 'sunsetsky', azimuth: -26, elevation: -14, lens: 35,
    players: [player(armed, { items: { r: item('sword'), l: item('shield') } })],
    world: world({ ground: 'grass', particles: { type: 'sparks', amount: 45, size: 55 }, props: [prop('rock', -26, -22), prop('rock', 30, -34, 60, 130)] }),
  }),
  mining: template('Mining', {
    light: 'lowkey', background: 'cave', azimuth: -24, elevation: 4,
    players: [player(miner, { items: { r: item('pickaxe'), l: item('torch') } })],
    world: world({ ground: 'stone', props: [prop('rock', -28, -14, 20, 140), prop('rock', 26, -20, 100, 170), prop('chest', 20, 2, -30)] }),
  }),
  camp: template('Camp night', {
    light: 'night', background: 'starnight', azimuth: -6, elevation: 10,
    players: [player('Sit', { x: -10, turn: 24 })],
    world: world({
      ground: 'grass', particles: { type: 'embers', amount: 35, size: 60 },
      props: [prop('campfire', 10, 4), prop('tree', -48, -52), prop('chest', 26, -16, -40), prop('fence', 2, -52)],
    }),
  }),
  nether: template('Nether battle', {
    light: 'blockbuster', background: 'netherscape', azimuth: -20, elevation: -8, lens: 35, roll: -6,
    players: [player(armed, { turn: -12, items: { r: item('sword'), l: item('shield') } })],
    world: world({ ground: 'netherrack', particles: { type: 'embers', amount: 90 }, props: [prop('rock', -34, -34, 30, 150), prop('campfire', 30, -22)] }),
  }),
  winter: template('Winter', {
    light: 'ice', background: 'daysky', azimuth: -18, elevation: 6,
    players: [player('Wave')],
    world: world({ ground: 'snow', particles: { type: 'snow', amount: 160 }, props: [prop('tree', -44, -46), prop('fence', 26, -20, -20)] }),
  }),
};

/**
 * The template as a scene in file form. `current` is the scene in use (also in file form): its players
 * give their skins to the slots in order, and `sample` fills the slots left over.
 */
export function templateScene(name, current, sample) {
  const t = TEMPLATES[name];
  const slots = t.optional && current.players.length > t.players.length ? [...t.players, t.optional] : t.players;
  const skins = [];
  const players = slots.slice(0, MAX_PLAYERS).map((slot, i) => {
    const mine = current.players[i];
    const skin = mine ? current.skins[mine.skin] : sample;
    let index = skins.findIndex(s => s.png === skin.png && s.slim === skin.slim);
    if (index < 0) index = skins.push(skin) - 1;
    return {
      name: mine?.name ?? `Player ${i + 1}`, skin: index, solid: mine?.solid ?? true, hidden: false,
      pose: structuredClone(slot.pose), items: { r: slot.items.r ?? null, l: slot.items.l ?? null }, cape: mine?.cape ?? null,
      x: slot.x, z: slot.z, lift: 0, turn: slot.turn, size: 100,
    };
  });
  return {
    ...current, skins, players, active: 0,
    lights: LIGHTS[t.light], look: t.light, background: t.background ?? LIGHTS[t.light].background,
    blur: t.background ? 8 : current.blur, floor: true, world: structuredClone(t.world), focus: null,
    camera: { ...current.camera, lens: t.lens, roll: t.roll, blur: 0, focus: 0, shape: t.shape },
  };
}
