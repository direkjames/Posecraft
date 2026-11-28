// Joint list, limits and pose operations. Values are in degrees and mean the same thing on both sides.

const axis = (key, label, min, max, free = [-180, 180]) => ({ key, label, min, max, free });
const arm = () => [axis('forward', 'Swing forward', -60, 180), axis('out', 'Raise sideways', -10, 170), axis('twist', 'Twist', -90, 90)];
const leg = () => [axis('forward', 'Swing forward', -45, 110), axis('out', 'Spread', -10, 70), axis('twist', 'Twist', -45, 45)];
// 135 is a hard stop: past it the joint folds into itself.
const hinge = () => [axis('bend', 'Bend', 0, 135, [-20, 135])];

export const JOINTS = {
  head: { label: 'Head', axes: [axis('nod', 'Nod', -45, 45), axis('turn', 'Turn', -80, 80), axis('tilt', 'Tilt', -35, 35)] },
  body: { label: 'Whole body', axes: [axis('lean', 'Lean', -30, 30), axis('turn', 'Turn', -180, 180), axis('tilt', 'Tilt', -30, 30)] },
  waist: { label: 'Waist', axes: [axis('bend', 'Bend', -20, 60, [-60, 60]), axis('side', 'Lean sideways', -30, 30, [-60, 60])] },
  rArm: { label: 'Right shoulder', axes: arm() },
  rElbow: { label: 'Right elbow', axes: hinge() },
  lArm: { label: 'Left shoulder', axes: arm() },
  lElbow: { label: 'Left elbow', axes: hinge() },
  rLeg: { label: 'Right hip', axes: leg() },
  rKnee: { label: 'Right knee', axes: hinge() },
  lLeg: { label: 'Left hip', axes: leg() },
  lKnee: { label: 'Left knee', axes: hinge() },
};

export const standing = () => Object.fromEntries(
  Object.entries(JOINTS).map(([id, j]) => [id, Object.fromEntries(j.axes.map(a => [a.key, 0]))]),
);

export function clamp(joint, key, value, limited = true) {
  const a = JOINTS[joint].axes.find(x => x.key === key);
  const [min, max] = limited ? [a.min, a.max] : a.free;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function mirrored(pose) {
  const out = structuredClone(pose);
  for (const part of ['Arm', 'Elbow', 'Leg', 'Knee']) {
    out['r' + part] = { ...pose['l' + part] };
    out['l' + part] = { ...pose['r' + part] };
  }
  for (const [joint, keys] of [['head', ['turn', 'tilt']], ['body', ['turn', 'tilt']], ['waist', ['side']]]) {
    for (const k of keys) out[joint][k] = -pose[joint][k] || 0;
  }
  return out;
}

// only the joints that differ from standing
const both = (part, values) => ({ ['r' + part]: { ...values }, ['l' + part]: { ...values } });

export const POSE_GROUPS = {
  Basic: {
    Stand: {},
    Wave: { head: { tilt: 8 }, rArm: { out: 145 }, lArm: { out: 15 }, lElbow: { bend: 30 } },
    Sit: { waist: { bend: -8 }, ...both('Arm', { forward: -35, out: 18 }), ...both('Leg', { forward: 90, out: 8 }), ...both('Knee', { bend: 8 }) },
    Crouch: { waist: { bend: 35 }, head: { nod: -20 }, ...both('Arm', { forward: 45, out: 15 }), ...both('Elbow', { bend: 50 }),
      ...both('Leg', { forward: 70, out: 15 }), ...both('Knee', { bend: 115 }) },
    Point: { head: { turn: -10 }, rArm: { forward: 90, out: 8 }, lArm: { out: 25, forward: -10 }, lElbow: { bend: 95 } },
    Salute: { rArm: { out: 78, forward: 18, twist: 90 }, rElbow: { bend: 135 }, lArm: { out: 3 } },
    'Arms crossed': { head: { nod: -4 }, rArm: { forward: 14, out: -6, twist: -80 }, rElbow: { bend: 95 }, lArm: { forward: 8, out: -4, twist: -80 }, lElbow: { bend: 85 } },
    Thinking: { head: { tilt: -10, nod: 8 }, rArm: { forward: 35, out: -4, twist: -30 }, rElbow: { bend: 135 }, lArm: { forward: 30, out: -8, twist: -85 }, lElbow: { bend: 85 } },
  },
  Action: {
    Run: { waist: { bend: 15 }, head: { nod: -8 }, rArm: { forward: 60 }, rElbow: { bend: 90 }, lArm: { forward: -45 }, lElbow: { bend: 80 },
      rLeg: { forward: -30 }, rKnee: { bend: 90 }, lLeg: { forward: 60 }, lKnee: { bend: 40 } },
    Walk: { rArm: { forward: -28 }, lArm: { forward: 28 }, rElbow: { bend: 12 }, lElbow: { bend: 20 }, rLeg: { forward: 30 }, lLeg: { forward: -25 }, lKnee: { bend: 20 } },
    Jump: { head: { nod: -15 }, ...both('Arm', { out: 150, forward: 15 }), ...both('Elbow', { bend: 20 }),
      rLeg: { forward: 45, out: 10 }, rKnee: { bend: 100 }, lLeg: { forward: -15, out: 10 }, lKnee: { bend: 70 } },
    Flying: { body: { lean: 70 }, head: { nod: -45 }, rArm: { forward: 175, out: 4 }, lArm: { forward: -15, out: 10 }, ...both('Leg', { out: 4 }), lKnee: { bend: 25 } },
    Falling: { body: { lean: -45, tilt: 12 }, head: { nod: 20 }, ...both('Arm', { out: 110, forward: 45 }), ...both('Elbow', { bend: 35 }),
      rLeg: { forward: 60, out: 20 }, rKnee: { bend: 40 }, lLeg: { forward: 20, out: 25 }, lKnee: { bend: 70 } },
    Climb: { waist: { bend: 8 }, head: { nod: -30 }, rArm: { forward: 165 }, rElbow: { bend: 15 }, lArm: { forward: 100 }, lElbow: { bend: 60 },
      rLeg: { forward: 15 }, rKnee: { bend: 25 }, lLeg: { forward: 85, out: 12 }, lKnee: { bend: 110 } },
    Kick: { waist: { bend: -12 }, rArm: { forward: -20, out: 50 }, lArm: { forward: 45, out: 40 }, ...both('Elbow', { bend: 40 }), rLeg: { forward: 95 }, rKnee: { bend: 8 }, lKnee: { bend: 12 } },
    Landing: { waist: { bend: 30 }, head: { nod: -30 }, rArm: { forward: 35, out: 5 }, rElbow: { bend: 20 }, lArm: { out: 75, forward: -20 },
      rLeg: { forward: 80, out: 10 }, rKnee: { bend: 120 }, lLeg: { forward: 10, out: 30 }, lKnee: { bend: 95 } },
  },
  Combat: {
    Hero: { head: { turn: 18, nod: -6 }, body: { turn: -15 }, ...both('Arm', { out: 30, forward: -10 }), ...both('Elbow', { bend: 105 }), ...both('Leg', { out: 12 }) },
    'Sword ready': { body: { turn: 20 }, head: { turn: -18 }, waist: { bend: 8 }, rArm: { forward: 25, out: 18 }, rElbow: { bend: 55 }, lArm: { forward: 20, out: 20 }, lElbow: { bend: 65 },
      rLeg: { forward: -18, out: 12 }, lLeg: { forward: 30, out: 8 }, lKnee: { bend: 30 } },
    'Sword swing': { body: { turn: -30 }, waist: { bend: 18 }, head: { turn: 22 }, rArm: { forward: 80, out: 55 }, rElbow: { bend: 15 }, lArm: { forward: -35, out: 30 },
      rLeg: { forward: 40, out: 10 }, rKnee: { bend: 40 }, lLeg: { forward: -28, out: 10 } },
    Overhead: { waist: { bend: -15 }, head: { nod: -5 }, ...both('Arm', { forward: 138, out: 8 }), ...both('Elbow', { bend: 15 }), rLeg: { forward: -22, out: 8 }, lLeg: { forward: 35, out: 8 }, lKnee: { bend: 35 } },
    'Bow aim': { body: { turn: -82 }, head: { turn: 62 }, lArm: { forward: 90 }, rArm: { forward: 80, out: 18, twist: -45 }, rElbow: { bend: 120 }, ...both('Leg', { out: 14 }) },
    'Shield block': { body: { turn: -20 }, waist: { bend: 15 }, head: { nod: -8, turn: 15 }, lArm: { forward: 60, out: 5, twist: -45 }, lElbow: { bend: 75 }, rArm: { forward: -20, out: 25 }, rElbow: { bend: 60 },
      rLeg: { forward: -25, out: 10 }, lLeg: { forward: 40, out: 8 }, lKnee: { bend: 45 } },
    Punch: { body: { turn: -25 }, waist: { bend: 12 }, head: { turn: 20 }, rArm: { forward: 92 }, lArm: { forward: 20, out: 15 }, lElbow: { bend: 125 }, rLeg: { forward: -25, out: 8 }, lLeg: { forward: 35, out: 8 }, lKnee: { bend: 30 } },
    Guard: { waist: { bend: 8 }, head: { nod: -6 }, ...both('Arm', { forward: 45, out: 8, twist: -20 }), ...both('Elbow', { bend: 115 }), ...both('Leg', { out: 16 }), ...both('Knee', { bend: 12 }) },
  },
  Fun: {
    Dance: { body: { tilt: 6 }, head: { tilt: -14 }, waist: { side: 14 }, rArm: { out: 125, forward: 10 }, rElbow: { bend: 45 }, lArm: { out: 55 }, lElbow: { bend: 90 },
      rLeg: { out: 18 }, lLeg: { forward: 35, out: 5 }, lKnee: { bend: 75 } },
    Dab: { head: { nod: 25, turn: -35, tilt: -12 }, waist: { side: -8 }, rArm: { forward: 75, out: -8, twist: -70 }, rElbow: { bend: 105 }, lArm: { out: 125 }, ...both('Leg', { out: 10 }) },
    Cheer: { head: { nod: -18 }, waist: { bend: -8 }, ...both('Arm', { out: 155 }), ...both('Leg', { out: 14 }) },
    Relax: { body: { lean: -22 }, waist: { bend: -12 }, head: { nod: 14, tilt: 8 }, ...both('Arm', { forward: -45, out: 20 }),
      rLeg: { forward: 105, out: 8 }, rKnee: { bend: 15 }, lLeg: { forward: 100, out: 12 }, lKnee: { bend: 95 } },
    Facepalm: { head: { nod: 20 }, waist: { bend: 8 }, rArm: { forward: 70, out: -8, twist: -25 }, rElbow: { bend: 130 }, lArm: { out: 5 } },
    Shrug: { head: { tilt: 14 }, ...both('Arm', { out: 30, forward: 10, twist: 75 }), ...both('Elbow', { bend: 90 }) },
  },
};

export const PRESETS_VALUES = Object.assign({}, ...Object.values(POSE_GROUPS));

/** A full, safe pose from whatever was passed in (a preset, or something read back from storage). */
export function sanitize(values) {
  const pose = standing();
  for (const [joint, keys] of Object.entries(pose)) {
    for (const key of Object.keys(keys)) {
      const v = values?.[joint]?.[key];
      if (Number.isFinite(v)) keys[key] = clamp(joint, key, v, false);
    }
  }
  return pose;
}

export const PRESETS = Object.fromEntries(Object.entries(PRESETS_VALUES).map(([name, v]) => [name, sanitize(v)]));

// Two players posed together. gap = how far apart they stand; turn = which way each faces (90 = to the picture's right).
const arms = (side, values, bend = 0) => ({ [side + 'Arm']: values, [side + 'Elbow']: { bend } });
export const DUOS = {
  'High five': { gap: 15, turn: [90, -90], poses: [
    sanitize({ ...arms('r', { forward: 130 }), head: { nod: -10 }, lArm: { out: 12 } }),
    sanitize({ ...arms('l', { forward: 130 }), head: { nod: -10 }, rArm: { out: 12 } })] },
  'Fist bump': { gap: 19, turn: [90, -90], poses: [
    sanitize({ ...arms('r', { forward: 90 }), lArm: { out: 12 } }), sanitize({ ...arms('l', { forward: 90 }), rArm: { out: 12 } })] },
  'Face off': { gap: 17, turn: [90, -90], poses: [PRESETS_VALUES.Guard, PRESETS_VALUES.Guard].map(sanitize) },
  'Back to back': { gap: 9, turn: [-90, 90], poses: [PRESETS_VALUES['Arms crossed'], PRESETS_VALUES['Arms crossed']].map(sanitize) },
  'Side by side': { gap: 17, turn: [12, -12], poses: [PRESETS_VALUES.Hero, PRESETS_VALUES.Wave].map(sanitize) },
};

/** A tiny front-and-side drawing of a pose, for its button. Returns SVG path data in a 36x44 box. */
export function stickFigure(pose) {
  const rad = d => (d * Math.PI) / 180;
  const rx = ([x, y, z], a) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  const ry = ([x, y, z], a) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
  const rz = ([x, y, z], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const body = v => ry(rx(rz(v, rad(pose.body.tilt)), rad(pose.body.lean)), rad(pose.body.turn));
  const torso = v => rz(rx(v, rad(pose.waist.bend)), rad(-pose.waist.side));
  const hip = [0, 0, 0], mid = [0, 6, 0], chest = add(mid, torso([0, 5, 0])), head = add(mid, torso([0, 10, 0]));
  const lines = [[hip, mid, chest, head]];
  for (const [side, s] of [['r', -1], ['l', 1]]) {
    const a = pose[side + 'Arm'], bend = rad(-pose[side + 'Elbow'].bend);
    const upper = v => rz(rx(ry(v, rad(s * a.twist)), rad(-a.forward)), rad(s * a.out));
    const shoulder = add(mid, torso([s * 3, 5, 0]));
    const elbow = add(shoulder, torso(upper([0, -5, 0])));
    const hand = add(elbow, torso(upper(rx([0, -5, 0], bend))));
    lines.push([chest, shoulder, elbow, hand]);
    const l = pose[side + 'Leg'];
    const leg = v => rz(rx(ry(v, rad(s * l.twist)), rad(-l.forward)), rad(s * l.out));
    const knee = add([s * 1.5, 0, 0], leg([0, -6, 0]));
    const foot = add(knee, leg(rx([0, -6, 0], rad(pose[side + 'Knee'].bend))));
    lines.push([hip, [s * 1.5, 0, 0], knee, foot]);
  }
  // seen from slightly to one side, so forward swings show
  const seen = lines.map(line => line.map(v => ry(body(v), rad(-28))));
  const all = seen.flat();
  const [minX, maxX] = [Math.min(...all.map(v => v[0])), Math.max(...all.map(v => v[0]))];
  const [minY, maxY] = [Math.min(...all.map(v => v[1])), Math.max(...all.map(v => v[1]))];
  const k = Math.min(30 / Math.max(1, maxX - minX), 34 / Math.max(1, maxY - minY));
  const point = v => `${(18 + (v[0] - (minX + maxX) / 2) * k).toFixed(1)} ${(23 - (v[1] - (minY + maxY) / 2) * k).toFixed(1)}`;
  const end = seen[0].at(-1);
  return seen.map(line => 'M' + line.map(point).join('L')).join('') + `M${point(add(end, [-1.2, 0, 0]))}L${point(add(end, [1.2, 0, 0]))}`;
}

/** A random but natural-looking pose. The ranges are far narrower than the joint limits on purpose. */
export function randomPose(random = Math.random) {
  const between = (min, max) => Math.round(min + random() * (max - min));
  const values = {
    head: { nod: between(-15, 12), turn: between(-30, 30), tilt: between(-12, 12) },
    body: { turn: between(-35, 35) },
    waist: { bend: between(-5, 18), side: between(-10, 10) },
  };
  for (const side of ['r', 'l']) {
    // a raised or reaching arm keeps its elbow fairly straight, or the forearm ends up over the face
    const style = random();
    const [forward, out, bend] = style < 0.55 ? [[-35, 35], [8, 35], [0, 70]]
      : style < 0.8 ? [[-5, 15], [115, 160], [0, 10]]
        : [[45, 95], [12, 45], [0, 35]];
    values[side + 'Arm'] = { forward: between(...forward), out: between(...out), twist: between(-12, 12) };
    values[side + 'Elbow'] = { bend: between(...bend) };
  }
  // one leg carries the weight, the other is free to step or kick
  const planted = random() < 0.5 ? 'r' : 'l';
  for (const side of ['r', 'l']) {
    const still = side === planted;
    values[side + 'Leg'] = { forward: still ? between(-6, 6) : between(-30, 50), out: between(2, 14) };
    values[side + 'Knee'] = { bend: still ? between(0, 8) : between(0, 70) };
  }
  return sanitize(values);
}
