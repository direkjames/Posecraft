// Shot sizes, angles, lenses and picture shapes.

// height and width of the frame in skin pixels, and how far its middle sits below the head's middle
export const SHOTS = {
  full: { label: 'Full body' },
  threequarter: { label: 'Knees up', height: 31, width: 20, drop: 9 },
  half: { label: 'Half body', height: 26, width: 18, drop: 6 },
  bust: { label: 'Bust', height: 21, width: 16, drop: 3 },
  close: { label: 'Close-up', height: 16.5, width: 14, drop: 0 },
  face: { label: 'Face', height: 10, width: 10, drop: 0 },
};

// azimuth: degrees around the character (0 = in front, negative = your left)
export const SIDES = {
  front: { label: 'Front', azimuth: 0 },
  left34: { label: '3/4 left', azimuth: -32 },
  right34: { label: '3/4 right', azimuth: 32 },
  left: { label: 'Side left', azimuth: -90 },
  right: { label: 'Side right', azimuth: 90 },
  back: { label: 'Back', azimuth: 180 },
  shoulder: { label: 'Over shoulder', azimuth: 152 },
};

export const HEIGHTS = {
  eye: { label: 'Eye level', elevation: 0 },
  low: { label: 'Low angle', elevation: -18 },
  worm: { label: "Worm's eye", elevation: -45 },
  high: { label: 'High angle', elevation: 28 },
  bird: { label: "Bird's eye", elevation: 65 },
};

export const LENSES = { 18: 'Ultra wide', 24: 'Wide', 35: 'Street', 50: 'Normal', 85: 'Portrait', 135: 'Telephoto', 200: 'Long' };
export const LENS_RANGE = [14, 200];

export const SHAPES = { '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 };

/** Pixel size of the saved picture: `short` is the shorter side. */
export function pictureSize(shape, short) {
  const ratio = SHAPES[shape];
  return ratio >= 1 ? [Math.round(short * ratio), short] : [short, Math.round(short / ratio)];
}

/** A safe camera setup from something read back from storage, or null if it makes no sense. */
export function cleanCamera(c) {
  const point = p => Array.isArray(p) && p.length === 3 && p.every(v => Number.isFinite(v) && Math.abs(v) < 5000);
  if (!point(c?.position) || !point(c?.target)) return null;
  const within = (v, min, max, fallback) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
  return {
    position: [...c.position], target: [...c.target],
    lens: within(c.lens, ...LENS_RANGE, 50),
    roll: within(c.roll, -45, 45, 0),
    blur: within(c.blur, 0, 100, 0),
    focus: within(c.focus, -30, 30, 0),
    shape: Object.hasOwn(SHAPES, c.shape) ? c.shape : '16:9',
  };
}
