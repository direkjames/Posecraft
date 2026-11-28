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
const PRESET_VALUES = {
  Stand: {},
  Wave: { head: { tilt: 8 }, rArm: { out: 145 }, lArm: { out: 15 }, lElbow: { bend: 30 } },
  Run: { waist: { bend: 15 }, head: { nod: -8 }, rArm: { forward: 60 }, rElbow: { bend: 90 }, lArm: { forward: -45 }, lElbow: { bend: 80 },
    rLeg: { forward: -30 }, rKnee: { bend: 90 }, lLeg: { forward: 60 }, lKnee: { bend: 40 } },
  Hero: { head: { turn: 18, nod: -6 }, body: { turn: -15 }, rArm: { out: 30, forward: -10 }, rElbow: { bend: 105 },
    lArm: { out: 30, forward: -10 }, lElbow: { bend: 105 }, rLeg: { out: 12 }, lLeg: { out: 12 } },
  Crouch: { waist: { bend: 35 }, head: { nod: -20 }, rArm: { forward: 45, out: 15 }, rElbow: { bend: 50 }, lArm: { forward: 45, out: 15 },
    lElbow: { bend: 50 }, rLeg: { forward: 70, out: 15 }, rKnee: { bend: 115 }, lLeg: { forward: 70, out: 15 }, lKnee: { bend: 115 } },
  Jump: { head: { nod: -15 }, rArm: { out: 150, forward: 15 }, rElbow: { bend: 20 }, lArm: { out: 150, forward: 15 }, lElbow: { bend: 20 },
    rLeg: { forward: 45, out: 10 }, rKnee: { bend: 100 }, lLeg: { forward: -15, out: 10 }, lKnee: { bend: 70 } },
  Sit: { waist: { bend: -8 }, rArm: { forward: -35, out: 18 }, lArm: { forward: -35, out: 18 }, rLeg: { forward: 90, out: 8 },
    lLeg: { forward: 90, out: 8 }, rKnee: { bend: 8 }, lKnee: { bend: 8 } },
};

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

export const PRESETS = Object.fromEntries(Object.entries(PRESET_VALUES).map(([name, v]) => [name, sanitize(v)]));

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
