// Everything in a scene that is not a player: ground, props, particles and the outline. No three.js here.

export const GROUNDS = { none: 'None', grass: 'Grass', stone: 'Stone', sand: 'Sand', planks: 'Planks', snow: 'Snow', netherrack: 'Netherrack' };
export const PROPS = { platform: 'Platform', steps: 'Steps', tree: 'Tree', rock: 'Rocks', chest: 'Chest', campfire: 'Campfire', fence: 'Fence' };
export const PARTICLES = { none: 'None', sparks: 'Sparks', embers: 'Embers', snow: 'Snow', hearts: 'Hearts', magic: 'Magic', smoke: 'Smoke' };
export const MAX_PROPS = 20;

export const PROP_RANGES = { x: [-80, 80], z: [-80, 80], y: [0, 48], turn: [-180, 180], size: [40, 200] };
export const PARTICLE_RANGES = { amount: [5, 200], size: [30, 250] };
export const OUTLINE_RANGES = { width: [0, 100] };

const within = (v, [min, max], fallback) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);

export const emptyWorld = () => ({
  ground: 'none',
  props: [],
  particles: { type: 'none', amount: 60, size: 100, seed: 1 },
  outline: { width: 0, color: '#ffffff', shadow: false },
});

export const newProp = (type, x = 0, z = -20) => ({ type, x, z, y: 0, turn: 0, size: 100 });

/** A safe world from file data: anything odd falls back to the empty one. */
export function cleanWorld(w) {
  const empty = emptyWorld();
  return {
    ground: Object.hasOwn(GROUNDS, w?.ground) ? w.ground : 'none',
    props: (Array.isArray(w?.props) ? w.props : [])
      .filter(p => Object.hasOwn(PROPS, p?.type))
      .slice(0, MAX_PROPS)
      .map(p => ({ type: p.type, ...Object.fromEntries(Object.entries(PROP_RANGES).map(([k, range]) => [k, within(p[k], range, k === 'size' ? 100 : 0)])) })),
    particles: {
      type: Object.hasOwn(PARTICLES, w?.particles?.type) ? w.particles.type : 'none',
      amount: within(w?.particles?.amount, PARTICLE_RANGES.amount, empty.particles.amount),
      size: within(w?.particles?.size, PARTICLE_RANGES.size, empty.particles.size),
      seed: within(w?.particles?.seed, [1, 1e6], 1),
    },
    outline: {
      width: within(w?.outline?.width, OUTLINE_RANGES.width, 0),
      color: /^#[0-9a-f]{6}$/i.test(w?.outline?.color) ? w.outline.color : empty.outline.color,
      shadow: w?.outline?.shadow === true,
    },
  };
}

/** A repeatable stream of numbers in 0..1. */
export function seeded(seed) {
  let n = (seed * 2654435761) % 2147483647 || 1;
  return () => (n = (n * 48271) % 2147483647) / 2147483647;
}

/** Where each particle floats around the cast, the same every time for the same seed. */
export function particlePlaces({ amount, seed }, { x, z, radius }) {
  const random = seeded(seed);
  return Array.from({ length: amount }, () => ({
    x: x + (random() - 0.5) * radius * 2.6,
    y: 1 + random() * 48,
    z: z + (random() - 0.5) * 44,
    scale: 0.5 + random(),
    spin: random() * Math.PI * 2,
    shade: random(),
  }));
}
