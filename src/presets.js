// Lighting looks and backgrounds. Background colors are [bottom left, top right].

const bg = (label, from, to) => ({ label, colors: [from, to] });

export const BACKGROUNDS = {
  golden: bg('Golden', '#f7d11e', '#d58f1c'),
  sky: bg('Sky', '#bfe4ff', '#4f8fe0'),
  dusk: bg('Dusk', '#ff8a5c', '#4a2d6b'),
  studio: bg('Studio gray', '#e9e6e2', '#aaa6a3'),
  white: bg('White', '#ffffff', '#e9e9ec'),
  charcoal: bg('Charcoal', '#34343a', '#0e0e11'),
  midnight: bg('Midnight', '#1b2440', '#07080f'),
  nightsky: bg('Night sky', '#243a6e', '#060a1c'),
  dawn: bg('Dawn', '#ffd3b0', '#9db4e8'),
  overcast: bg('Overcast', '#d5dade', '#97a0a8'),
  neon: bg('Neon', '#3a0a5e', '#071a3d'),
  fire: bg('Fire', '#ff7a18', '#4a0d05'),
  ice: bg('Ice', '#e8fbff', '#7fb8d8'),
  mint: bg('Mint', '#d6f7e3', '#4fb58a'),
  emerald: bg('Emerald', '#0f5c46', '#04150f'),
  candy: bg('Candy', '#ffc2e2', '#a9d8ff'),
  teal: bg('Teal', '#2d7f86', '#0b2b33'),
  blood: bg('Blood', '#4a0a10', '#0a0203'),
  custom: bg('Custom', '#ff9a5a', '#5a4ad1'),
  // painted by scenery.js; the colors are only for the button
  daysky: { ...bg('Day sky', '#bfe0ff', '#5a9df0'), scenery: true },
  sunsetsky: { ...bg('Sunset sky', '#ff9a4d', '#3b2c6e'), scenery: true },
  starnight: { ...bg('Starry night', '#142450', '#050a1f'), scenery: true },
  cave: { ...bg('Cave', '#2a2c31', '#101114'), scenery: true },
  netherscape: { ...bg('Nether', '#b8390f', '#1d0507'), scenery: true },
  endscape: { ...bg('The End', '#1d1030', '#07040d'), scenery: true },
  clear: { label: 'Transparent' },
};

// Every preset is a complete look: anything it does not name comes from here.
// direction: degrees around the character (0 = from the front), height: degrees above the horizon
export const DEFAULT_LOOK = {
  background: 'studio', color: '#ffffff', strength: 100, direction: 35, height: 40, brightness: 100, glow: 35,
  ambient: 100, soft: 100, sky: '#ffffff',
  rimLeft: '#ffffff', rimLeftPower: 50, rimRight: '#ffffff', rimRightPower: 50,
  extra: false, extraColor: '#ffffff', extraDirection: -60, extraHeight: 20, extraStrength: 60,
  grade: 0, shadowTint: '#1d5f73', highTint: '#ffb066', saturation: 100, grain: 0, vignette: 0,
};

const look = (group, label, values) => ({ ...DEFAULT_LOOK, group, label, ...values });
const rims = (left, leftPower, right, rightPower = leftPower) =>
  ({ rimLeft: left, rimLeftPower: leftPower, rimRight: right, rimRightPower: rightPower });
const extra = (color, direction, height, strength) =>
  ({ extra: true, extraColor: color, extraDirection: direction, extraHeight: height, extraStrength: strength });
const grade = (amount, shadowTint, highTint) => ({ grade: amount, shadowTint, highTint });

export const GROUPS = ['Basic', 'Studio', 'Cinematic', 'Outdoors', 'Color'];

export const LIGHTS = {
  golden: look('Basic', 'Golden', { background: 'golden', color: '#fff0dc', direction: 38, height: 42, sky: '#cdd8ff', glow: 60, ...rims('#ff8a1e', 100, '#dce8ff') }),
  sunset: look('Basic', 'Sunset', { background: 'dusk', color: '#ffb070', strength: 105, direction: 65, height: 20, sky: '#9d8ad6', ambient: 90, glow: 60, ...rims('#ff4f7b', 90, '#ffc46b') }),
  studio: look('Basic', 'Studio', { strength: 90, direction: 25, height: 45, ambient: 130, glow: 15, ...rims('#ffffff', 35, '#ffffff') }),
  moonlight: look('Basic', 'Moonlight', { background: 'midnight', color: '#a9c4ff', strength: 80, direction: -40, height: 50, sky: '#5566aa', ambient: 80, glow: 50, ...rims('#3d6bff', 100, '#8fe3ff') }),
  rim: look('Basic', 'Rim color', { background: 'midnight', strength: 45, direction: 10, height: 35, sky: '#8890b0', ambient: 60, glow: 80, ...rims('#ff2f7d', 180, '#23d5ff') }),

  softbox: look('Studio', 'Softbox', { strength: 85, direction: 10, height: 30, soft: 280, ambient: 140, glow: 10, ...rims('#ffffff', 20, '#ffffff') }),
  highkey: look('Studio', 'High key', { background: 'white', strength: 90, direction: 15, height: 40, soft: 260, ambient: 200, brightness: 118, glow: 20, ...rims('#ffffff', 40, '#ffffff') }),
  lowkey: look('Studio', 'Low key', { background: 'charcoal', strength: 95, direction: 55, height: 35, soft: 200, ambient: 30, strength: 135, direction: 20, ambient: 55, brightness: 112, glow: 10, vignette: 35, ...rims('#9fb4d6', 25, '#ffffff', 15) }),
  rembrandt: look('Studio', 'Rembrandt', { background: 'charcoal', color: '#ffe4c4', strength: 125, direction: 48, height: 48, soft: 80, ambient: 45, strength: 145, direction: 35, ambient: 55, brightness: 108, glow: 10, vignette: 25, ...rims('#ffffff', 15, '#ffd9a8', 30) }),
  split: look('Studio', 'Split', { background: 'charcoal', strength: 130, direction: 92, height: 8, soft: 60, ambient: 25, strength: 150, direction: -78, ambient: 45, brightness: 115, glow: 10, ...rims('#ffffff', 10, '#ffffff', 20) }),
  butterfly: look('Studio', 'Butterfly', { color: '#fff4ea', strength: 105, direction: 0, height: 58, soft: 120, ambient: 95, glow: 30, ...rims('#ffffff', 35, '#ffffff') }),
  backlit: look('Studio', 'Backlit', { background: 'studio', strength: 40, direction: 170, height: 35, ambient: 70, glow: 90, ...rims('#fff3dd', 220, '#fff3dd') }),
  spotlight: look('Studio', 'Spotlight', { background: 'charcoal', color: '#fff6e0', strength: 150, direction: 5, height: 72, soft: 30, ambient: 20, strength: 190, height: 52, ambient: 35, brightness: 115, vignette: 50, glow: 35, vignette: 60, ...rims('#ffffff', 15, '#ffffff') }),

  tealorange: look('Cinematic', 'Teal & Orange', { background: 'teal', color: '#ffb27a', strength: 110, direction: 50, height: 28, sky: '#3f9aa8', ambient: 100, glow: 45, ...rims('#ff8c3a', 90, '#2fd0d8', 100), ...grade(65, '#0f6b78', '#ffa560'), grain: 18, vignette: 30 }),
  blockbuster: look('Cinematic', 'Blockbuster', { background: 'charcoal', color: '#ffc27d', strength: 135, direction: 52, height: 30, sky: '#48618f', ambient: 55, glow: 55, ...rims('#ff7a1a', 60, '#4ea8ff', 170), ...grade(45, '#123a5c', '#ffb25c'), grain: 15, vignette: 40 }),
  cyberpunk: look('Cinematic', 'Cyberpunk', { background: 'neon', color: '#d9b8ff', strength: 55, direction: 20, height: 30, sky: '#4a2f8f', ambient: 80, glow: 85, ...rims('#ff1f9c', 200, '#00e5ff'), ...extra('#ff2fb0', -75, 5, 55), ...grade(40, '#241066', '#ff7ad9'), saturation: 115, grain: 15, vignette: 30 }),
  goldenhour: look('Cinematic', 'Golden Hour', { background: 'golden', color: '#ffb455', strength: 135, direction: 68, height: 13, soft: 60, sky: '#a9b4ff', ambient: 75, glow: 70, ...rims('#ff9a2e', 130, '#ffe2a8', 90), ...grade(35, '#5a3a7a', '#ffc24d'), saturation: 110, grain: 8, vignette: 20 }),
  bluehour: look('Cinematic', 'Blue Hour', { background: 'nightsky', color: '#9ab6ff', strength: 70, direction: -35, height: 25, sky: '#5878c8', ambient: 120, glow: 45, ...rims('#ffa04d', 110, '#6f9bff', 80), ...grade(35, '#14306b', '#ffc58a'), grain: 10, vignette: 30 }),
  thriller: look('Cinematic', 'Thriller', { background: 'charcoal', color: '#e8eedd', strength: 125, direction: 80, height: 15, soft: 40, sky: '#4f6b3a', ambient: 55, strength: 165, direction: -55, ambient: 80, brightness: 125, vignette: 45, glow: 20, ...rims('#6f8f4a', 60, '#c8d8b0', 40), ...grade(55, '#1f3d22', '#d9d9a0'), saturation: 75, grain: 40, vignette: 55 }),
  hero: look('Cinematic', 'Hero Reveal', { background: 'dusk', color: '#ffd2a0', strength: 55, direction: 20, height: -18, sky: '#5a4a8a', ambient: 55, glow: 100, ...rims('#ffb03a', 230, '#ff6a3d', 210), ...extra('#ffe9c4', 165, 55, 90), ...grade(30, '#2a1650', '#ffb868'), grain: 10, vignette: 40 }),
  dramatic: look('Cinematic', 'Dramatic', { background: 'charcoal', strength: 150, direction: 70, height: 42, soft: 35, ambient: 18, glow: 20, ...rims('#ffffff', 10, '#bcd0ff', 90), grain: 12, vignette: 45 }),
  noir: look('Cinematic', 'Noir', { background: 'studio', strength: 140, direction: 62, height: 38, soft: 25, ambient: 30, glow: 25, ...rims('#ffffff', 40, '#ffffff', 70), saturation: 0, grain: 45, vignette: 60 }),
  horror: look('Cinematic', 'Horror', { background: 'blood', color: '#9dff7a', strength: 95, direction: 8, height: -42, soft: 30, sky: '#3a2a55', ambient: 40, glow: 35, ...rims('#8a0f1f', 130, '#3bff8a', 50), ...grade(35, '#2a0618', '#c8ff9a'), saturation: 85, grain: 35, vignette: 65 }),

  daylight: look('Outdoors', 'Daylight', { background: 'sky', color: '#fff8ea', strength: 120, direction: 35, height: 52, soft: 40, sky: '#a8d2ff', ambient: 130, glow: 20, ...rims('#ffffff', 30, '#dcefff') }),
  dawn: look('Outdoors', 'Dawn', { background: 'dawn', color: '#ffc4a0', strength: 90, direction: -70, height: 14, sky: '#b8c4ff', ambient: 120, glow: 55, ...rims('#ffab8a', 90, '#cfe0ff', 60) }),
  overcast: look('Outdoors', 'Overcast', { background: 'overcast', color: '#eef2f6', strength: 40, direction: 20, height: 70, soft: 300, sky: '#d8e2ec', ambient: 180, glow: 8, ...rims('#ffffff', 15, '#ffffff'), saturation: 90 }),
  night: look('Outdoors', 'Night', { background: 'nightsky', color: '#7f9cff', strength: 55, direction: -50, height: 60, soft: 50, sky: '#2c3f78', ambient: 65, strength: 85, direction: -25, ambient: 90, brightness: 120, glow: 45, ...rims('#4f6fff', 80, '#a9c4ff', 120), ...extra('#ffb25c', 75, 8, 45), vignette: 35 }),

  neonlights: look('Color', 'Neon', { background: 'neon', strength: 25, direction: 0, height: 30, sky: '#4b3a8a', ambient: 60, glow: 90, ...rims('#ff00cc', 240, '#00f0ff'), ...extra('#ff00cc', -85, 10, 90), saturation: 120 }),
  fire: look('Color', 'Fire', { background: 'fire', color: '#ff9a3c', strength: 120, direction: 30, height: -25, soft: 70, sky: '#7a2a12', ambient: 80, glow: 80, ...rims('#ff3d00', 190, '#ffc400', 150), ...extra('#ff5a1f', -55, -10, 60) }),
  ice: look('Color', 'Ice', { background: 'ice', color: '#e6f7ff', strength: 95, direction: -30, height: 45, sky: '#8fd4ff', ambient: 140, glow: 55, ...rims('#7fe3ff', 130, '#ffffff', 90) }),
  emerald: look('Color', 'Emerald', { background: 'emerald', color: '#eafff2', strength: 85, direction: 35, height: 35, sky: '#1f8a63', ambient: 80, glow: 65, ...rims('#18ff9c', 180, '#b4ff5a', 110) }),
  candy: look('Color', 'Candy', { background: 'candy', color: '#fff2fa', strength: 95, direction: 25, height: 45, soft: 200, sky: '#c9d8ff', ambient: 150, glow: 45, ...rims('#ff7ac0', 110, '#7ad0ff'), saturation: 110 }),
};
