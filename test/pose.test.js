import test from 'node:test';
import assert from 'node:assert/strict';
import { boxData, jointData, jointPositions, miter, positions, swing, trimmed, voxelize } from '../src/geometry.js';
import { DUOS, POSE_GROUPS, stickFigure, standing, mirrored, clamp, sanitize, JOINTS, PRESETS, randomPose } from '../src/pose.js';
import { loadList, storeList } from '../src/saved.js';
import { cleanCamera, pictureSize, SHAPES } from '../src/camera.js';
import { readAnswer } from '../src/lookup.js';
import { RANGES, ITEM_RANGES, CAPE_RANGES, VERSION, cleanGear, cleanScene, cleanBackup, backup, conflicts, merge, parse } from '../src/scene.js';
import { MAX_PLAYERS, bounds, clampPlace, freeSpot, newPlayer, snapshot, signature } from '../src/cast.js';
import { BACKGROUNDS, DEFAULT_LOOK, GROUPS, LIGHTS } from '../src/presets.js';
import { readFileSync } from 'node:fs';
import { TEMPLATES, templateScene } from '../src/templates.js';
import { SHOTS } from '../src/camera.js';
import { MAX_PROPS, PROP_RANGES, PARTICLE_RANGES, OUTLINE_RANGES, emptyWorld, cleanWorld, newProp, particlePlaces } from '../src/world.js';
import { ITEMS, TORCH_FLAME, TORCH_STICK, BLOCK_FACES, extrude, box } from '../src/props.js';

const close = (a, b, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-5, `${what}: ${a} vs ${b}`));

test('both halves of a bent joint meet exactly', () => {
  for (const [bend, lean] of [[2.3, 0], [-2.3, 0], [1, 0.5], [-0.3, -0.5]]) {
    for (const x of [-4, 0, 2]) for (const z of [-2.25, 0, 2]) {
      const t = miter(x, z, bend, lean);
      close(swing([x, -t, z], bend, lean), [x, t, z], `${bend},${lean} at ${x},${z}`);
    }
  }
});

test('bending never stretches pixels: each point stays put or sits on the cut', () => {
  const bend = -(135 * Math.PI) / 180;
  for (const [up, sign] of [[true, 1], [false, -1]]) {
    const { verts } = boxData({ w: 4, h: 12, d: 4, origin: [40, 16], rows: up ? [0, 6] : [6, 12], up, caps: [] });
    const farY = up ? 6 : -6;
    const straight = positions(verts, () => 0, farY);
    const bent = trimmed(verts, (x, z) => sign * miter(x, z, bend), farY);
    verts.forEach(({ x, z }, i) => {
      const y = bent[i * 3 + 1], cut = sign * miter(x, z, bend);
      assert.ok(Math.abs(y - straight[i * 3 + 1]) < 1e-5 || Math.abs(y - cut) < 1e-5);
    });
  }
});

test('the rounded filler joins both halves and never sticks out past the limb', () => {
  const bend = -(135 * Math.PI) / 180;
  const { verts } = jointData({ w: 4, d: 4, origin: [40, 16], rows: [5, 6] });
  const p = jointPositions(verts, bend, 0, 1);
  verts.forEach(({ x, z, f }, i) => {
    const point = [...p.slice(i * 3, i * 3 + 3)];
    const outside = miter(x, z, bend) <= 0;
    if (outside && f === 0) close(point, [x, 0, z], 'fixed end');
    if (outside && f === 1) close(point, swing([x, 0, z], bend, 0), 'moving end');
    assert.ok(Math.hypot(point[1], point[2]) <= 2 + 1e-5, 'inside the limb radius');
  });
});

test('the joint never passes the far end of a half at the hinge limit', () => {
  assert.ok(Math.abs(miter(0, 2.25, (135 * Math.PI) / 180)) < 6.25);
});

test('skin boxes use pixels inside the right texture area and face outward', () => {
  const { verts, uvs } = boxData({ w: 8, h: 8, d: 8, origin: [0, 0], up: true, caps: ['top', 'bottom'] });
  for (let i = 0; i < uvs.length; i += 2) {
    assert.ok(uvs[i] >= 0 && uvs[i] <= 0.5 && uvs[i + 1] >= 0 && uvs[i + 1] <= 0.25);
  }
  const p = positions(verts, () => 0, 8);
  for (let i = 0; i < p.length; i += 9) {
    const a = [0, 1, 2].map(k => p[i + 3 + k] - p[i + k]), b = [0, 1, 2].map(k => p[i + 6 + k] - p[i + k]);
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const centre = [0, 1, 2].map(k => (p[i + k] + p[i + 3 + k] + p[i + 6 + k]) / 3 - (k === 1 ? 4 : 0));
    assert.ok(n[0] * centre[0] + n[1] * centre[1] + n[2] * centre[2] > 0, `triangle ${i / 9} faces inward`);
  }
});

test('mirroring swaps sides and is its own undo', () => {
  const pose = standing();
  pose.rArm.out = 90;
  pose.head.turn = 20;
  const flipped = mirrored(pose);
  assert.equal(flipped.lArm.out, 90);
  assert.equal(flipped.rArm.out, 0);
  assert.equal(flipped.head.turn, -20);
  assert.deepEqual(mirrored(flipped), pose);
});

test('limits clamp, and the elbow keeps a hard stop with limits off', () => {
  assert.equal(clamp('rElbow', 'bend', 500, false), 135);
  assert.equal(clamp('head', 'turn', 120), 80);
  assert.equal(clamp('head', 'turn', 120, false), 120);
});

test('3D outer layer: only opaque pixels become solid, closed cubes of the right depth', () => {
  const flat = boxData({ w: 8, h: 8, d: 8, inflate: 0.5, origin: [32, 0], up: true, caps: ['top', 'bottom'] });
  assert.equal(voxelize(flat, 0.5, 9, () => false).verts.length, 0);
  const solid = voxelize(flat, 0.5, 9, () => true);
  assert.equal(solid.verts.length, (flat.verts.length / 6) * 36);
  const p = positions(solid.verts, () => -0.5, 8.5);
  for (let c = 0; c < p.length; c += 36 * 3) {
    // every corner of the cube is shared by three faces, and it is exactly depth thick on one axis
    const points = new Map();
    for (let i = 0; i < 36; i++) points.set([...p.slice(c + i * 3, c + i * 3 + 3)].map(v => v.toFixed(3)).join(), true);
    assert.equal(points.size, 8, `cube ${c / 108} is not closed`);
    const spans = [0, 1, 2].map(axis => { const v = [...points.keys()].map(k => Number(k.split(',')[axis])); return Math.max(...v) - Math.min(...v); });
    assert.ok(spans.some(s => Math.abs(s - 0.5) < 0.01), String(spans));
  }
});

test('3D outer layer faces all point outward, above and below a joint', () => {
  for (const [up, farY] of [[true, 6.25], [false, -6.25]]) {
    const flat = boxData({ w: 4, h: 12, d: 4, inflate: 0.25, origin: [40, 32], rows: up ? [0, 6] : [6, 12], up, caps: [up ? 'top' : 'bottom'] });
    const solid = voxelize(flat, 0.25, 6.25, () => true, Math.sign(farY));
    const p = positions(solid.verts, () => 0, farY);
    for (let c = 0; c < solid.verts.length; c += 36) {
      const point = i => [0, 1, 2].map(k => p[(c + i) * 3 + k]);
      const all = Array.from({ length: 36 }, (_, i) => point(i));
      const middle = [0, 1, 2].map(k => all.reduce((s, q) => s + q[k], 0) / 36);
      for (let i = 0; i < 36; i += 3) {
        const [a, b, d] = [all[i], all[i + 1], all[i + 2]];
        const e = b.map((x, k) => x - a[k]), f = d.map((x, k) => x - a[k]);
        const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
        assert.ok(n.reduce((s, x, k) => s + x * (a[k] - middle[k]), 0) > 0, 'inward face');
      }
    }
  }
});

test('preset poses stay inside the joint limits', () => {
  for (const [name, pose] of Object.entries(PRESETS)) {
    for (const [joint, values] of Object.entries(pose)) {
      // flying and falling tip the whole body further than the slider limits
      for (const [key, v] of Object.entries(values)) assert.equal(clamp(joint, key, v, joint !== 'body'), v, `${name} ${joint}.${key}`);
    }
  }
  assert.equal(Object.keys(PRESETS.Stand).length, Object.keys(JOINTS).length);
});

test('saved poses survive a round trip and bad data is ignored', () => {
  const box = new Map(), storage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  storeList(storage, 'pose', [{ name: 'a', pose: PRESETS.Run }]);
  assert.deepEqual(loadList(storage, 'pose'), [{ name: 'a', pose: PRESETS.Run }]);
  for (const junk of ['nonsense', '{}', '[null,{"name":5}]']) {
    box.set('posecraft-poses', junk);
    assert.deepEqual(loadList(storage, 'pose'), []);
  }
  assert.deepEqual(sanitize({ rElbow: { bend: 'x' }, nope: 1 }), standing());
  assert.equal(sanitize({ rElbow: { bend: 9999 } }).rElbow.bend, 135);
});

test('saved cameras are checked, and every shape has a sensible size', () => {
  const good = { position: [1, 2, 3], target: [0, 17, 0], lens: 85, roll: 5, blur: 20, focus: -2, shape: '1:1' };
  assert.deepEqual(cleanCamera(good), good);
  assert.equal(cleanCamera({ ...good, position: [1, 'x', 3] }), null);
  assert.equal(cleanCamera(undefined), null);
  const odd = cleanCamera({ ...good, lens: 9999, shape: 'toString' });
  assert.equal(odd.lens, 200);
  assert.equal(odd.shape, '16:9');
  const box = new Map([['posecraft-cameras', JSON.stringify([{ name: 'bad' }, { name: 'ok', camera: good }])]]);
  assert.deepEqual(loadList({ getItem: k => box.get(k) }, 'camera'), [{ name: 'ok', camera: good }]);
  for (const [shape, ratio] of Object.entries(SHAPES)) {
    const [w, h] = pictureSize(shape, 2160);
    assert.equal(Math.min(w, h), 2160);
    assert.ok(Math.abs(w / h - ratio) < 0.001);
  }
});

test('username answers: Mojang textures only, slim detected, clear errors', () => {
  const answer = skin => ({ data: { player: { username: 'Someone', properties: [{ name: 'textures', value: btoa(JSON.stringify({ textures: { SKIN: skin } })) }] } } });
  const url = 'http://textures.minecraft.net/texture/' + 'ab12'.repeat(10);
  assert.deepEqual(readAnswer(answer({ url, metadata: { model: 'slim' } })), { url: url.replace('http', 'https'), slim: true, name: 'Someone' });
  assert.throws(() => readAnswer(answer({ url: 'https://evil.example/texture/' + 'a'.repeat(40) })), /no custom skin/);
  assert.throws(() => readAnswer(answer(undefined)), /no custom skin/);
  assert.throws(() => readAnswer({ data: {} }), /No Minecraft/);
});

test('random poses are varied, whole and inside the joint limits', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 500; seed++) {
    let n = seed;
    const pose = randomPose(() => (n = (n * 48271) % 2147483647) / 2147483647);
    for (const [joint, values] of Object.entries(pose)) {
      for (const [key, v] of Object.entries(values)) assert.equal(clamp(joint, key, v), v, `seed ${seed} ${joint}.${key}`);
    }
    seen.add(JSON.stringify(pose));
  }
  assert.ok(seen.size > 490);
  for (const edge of [0, 0.999999]) {
    const pose = randomPose(() => edge);
    for (const [joint, values] of Object.entries(pose)) {
      for (const [key, v] of Object.entries(values)) assert.equal(clamp(joint, key, v), v);
    }
  }
});

test('every lighting preset is complete and fits its controls', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(Object.keys(LIGHTS).length >= 30);
  for (const [name, l] of Object.entries(LIGHTS)) {
    assert.ok(GROUPS.includes(l.group) && l.label, name);
    assert.ok(BACKGROUNDS[l.background]?.colors, `${name} background`);
    for (const [key, fallback] of Object.entries(DEFAULT_LOOK)) {
      if (key === 'background') continue;
      assert.equal(typeof l[key], typeof fallback, `${name}.${key}`);
      if (typeof fallback === 'string') assert.match(l[key], /^#[0-9a-f]{6}$/, `${name}.${key}`);
      if (typeof fallback === 'number') {
        const range = new RegExp(`id="l-${key}" type="range" min="(-?\\d+)" max="(\\d+)"`).exec(html);
        assert.ok(range, `no control for ${key}`);
        assert.ok(l[key] >= Number(range[1]) && l[key] <= Number(range[2]), `${name}.${key} = ${l[key]}`);
      }
    }
    for (const key of Object.keys(l)) assert.ok(key in DEFAULT_LOOK || key === 'group' || key === 'label', `${name} has stray ${key}`);
  }
});

test('players: new ones find room, bounds cover them, and undo sees real changes only', () => {
  const skin = {}, cast = [];
  for (let id = 1; id <= MAX_PLAYERS; id++) cast.push(newPlayer(id, { skin, pose: standing(), x: freeSpot(cast) }));
  assert.equal(new Set(cast.map(p => p.x)).size, MAX_PLAYERS);
  const { x, radius } = bounds(cast);
  for (const p of cast) assert.ok(Math.abs(p.x - x) + 10 < radius);
  assert.deepEqual(bounds([cast[0]]), { x: 0, z: 0, radius: 30 });
  assert.equal(clampPlace('x', 999), 40);

  const before = snapshot(cast);
  cast[0].rig = { not: 'saved' };
  assert.equal(signature(snapshot(cast)), signature(before));
  cast[0].pose.head.turn = 10;
  assert.notEqual(signature(snapshot(cast)), signature(before));
  assert.equal(before[0].pose.head.turn, 0, 'snapshots do not share poses');
  cast[0].pose.head.turn = 0;
  cast[1].skin = {};
  assert.notEqual(signature(snapshot(cast)), signature(before));
});

const goodScene = () => ({
  app: 'posecraft', type: 'scene', version: VERSION,
  skins: [{ png: 'data:image/png;base64,iVBORw0KGgo=', slim: true }],
  players: [{
    name: 'A', skin: 0, solid: true, hidden: false, pose: PRESETS.Run,
    items: { r: { type: 'sword', turn: 10, slide: 1, size: 120 }, l: { type: 'custom', png: 'data:image/png;base64,iVBORw0KGgo=', turn: 0, slide: 0, size: 100 } },
    cape: { png: 'data:image/png;base64,iVBORw0KGgo=', mode: 'elytra', lift: 20, spread: 45 },
    x: 5, z: -3, lift: 2, turn: 40, size: 120,
  }],
  active: 0, lights: { ...DEFAULT_LOOK, strength: 150, color: '#123456' }, look: 'golden', background: 'sky', custom: ['#000000', '#ffffff'],
  photo: null, blur: 30, floor: false, focus: [1, 2, 3], size: 2160,
  world: { ground: 'sand', props: [newProp('tree', 10, -30)], particles: { type: 'snow', amount: 80, size: 120, seed: 4 }, outline: { width: 40, color: '#ff0000', shadow: true } },
  camera: { position: [0, 20, 90], target: [0, 17, 0], lens: 85, roll: 0, blur: 0, focus: 0, shape: '1:1' },
});

test('a good scene comes through unchanged', () => {
  const scene = goodScene();
  assert.deepEqual(cleanScene(JSON.parse(JSON.stringify(scene))), scene);
});

test('bad or hostile scene files are refused', () => {
  const broken = [
    s => { s.app = 'other'; }, s => { s.type = 'backup'; }, s => { s.version = 99; }, s => { s.players = []; },
    s => { s.players = Array(5).fill(s.players[0]); }, s => { s.players[0].skin = 3; }, s => { s.camera = null; },
    s => { s.skins[0].png = 'https://example.com/skin.png'; }, s => { s.skins[0].png = 'data:text/html;base64,PGI+'; },
    s => { s.skins[0].png = 'data:image/png;base64,' + 'A'.repeat(200_000); },
  ];
  for (const [i, spoil] of broken.entries()) {
    const scene = goodScene();
    spoil(scene);
    assert.throws(() => cleanScene(scene), Error, `case ${i}`);
  }
  for (const junk of [null, 5, 'text', []]) assert.throws(() => cleanScene(junk));
  assert.throws(() => parse('{not json'), /damaged/);
  const odd = goodScene();
  Object.assign(odd.lights, { strength: 1e9, color: 'url(x)', extra: 'yes' });
  Object.assign(odd, { background: 'toString', photo: 'https://example.com/p.jpg', size: 99999 });
  odd.players[0].x = 1e9;
  const clean = cleanScene(odd);
  assert.deepEqual([clean.lights.strength, clean.lights.color, clean.lights.extra], [200, DEFAULT_LOOK.color, false]);
  assert.deepEqual([clean.background, clean.photo, clean.size, clean.players[0].x], ['golden', null, 1440, 40]);
});

test('lighting ranges match the controls', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    assert.ok(html.includes(`id="l-${key}" type="range" min="${min}" max="${max}"`), key);
  }
});

test('backups import without losing anything unasked', () => {
  const mine = [{ name: 'a', pose: PRESETS.Run }, { name: 'b', pose: PRESETS.Sit }];
  const theirs = cleanBackup(JSON.parse(JSON.stringify(backup([{ name: 'a', pose: PRESETS.Jump }, mine[1], { name: 'c', pose: PRESETS.Hero }, { name: '' }], [])))).poses;
  assert.deepEqual(conflicts(mine, theirs), ['a']);
  const both = merge(mine, theirs, 'both');
  assert.deepEqual(both.list.map(p => p.name), ['a', 'b', 'a (2)', 'c']);
  assert.deepEqual([both.added, both.replaced, both.skipped], [2, 0, 1]);
  const replaced = merge(mine, theirs, 'replace');
  assert.deepEqual(replaced.list[0].pose, PRESETS.Jump);
  assert.equal(replaced.list.length, 3);
  assert.deepEqual(merge(mine, theirs, 'skip').list.slice(0, 2), mine);
  const full = Array.from({ length: 50 }, (_, i) => ({ name: `p${i}`, pose: PRESETS.Run }));
  assert.equal(merge(full, [{ name: 'new', pose: PRESETS.Sit }], 'both').skipped, 1);
  assert.throws(() => cleanBackup(goodScene()), /scene/);
});

test('items: solid pixels around the grip, and boxes with sensible texture areas', () => {
  assert.equal(extrude({ width: 1, height: 1, colors: [1] }).positions.length / 3, 36);
  // two neighbours share no inner faces
  assert.equal(extrude({ width: 2, height: 1, colors: [1, 2] }).positions.length / 3, 60);
  assert.equal(extrude({ width: 1, height: 2, colors: [1, 2] }).positions.length / 3, 60);
  // the grip pixel ends up at the origin
  const { positions: p } = extrude({ width: 4, height: 4, colors: Array(16).fill(1) }, [1, 3]);
  const range = k => { const v = p.filter((_, i) => i % 3 === k); return [Math.min(...v), Math.max(...v)]; };
  assert.deepEqual([range(0), range(1)], [[-1, 3], [-1, 3]]);
  for (const rects of [TORCH_FLAME, TORCH_STICK, BLOCK_FACES]) {
    const shape = box(2, 8, 2, rects);
    assert.equal(shape.positions.length / 3, 36);
    assert.equal(shape.uvs.length / 2, 36);
    assert.ok(shape.uvs.every(v => v >= 0 && v <= 1));
  }
  assert.deepEqual(Object.keys(ITEMS), ['sword', 'pickaxe', 'axe', 'shovel', 'bow', 'shield', 'torch', 'block']);
});

test('pose groups, duos and their drawings are complete', () => {
  const names = Object.values(POSE_GROUPS).flatMap(Object.keys);
  assert.ok(names.length >= 30);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(stickFigure(PRESETS[name]), /^M[\d. -]+L/, name);
  assert.ok(!stickFigure(PRESETS.Flying).includes('NaN'));
  for (const duo of Object.values(DUOS)) assert.equal(duo.poses.length, 2);
});

test('gear from a file is checked; scenes without it still open', () => {
  const none = cleanGear({});
  assert.deepEqual(none, { items: { r: null, l: null }, cape: null });
  const bad = cleanGear({ items: { r: { type: 'toString' }, l: { type: 'custom', png: 'https://example.com/x.png' } }, cape: { png: 'javascript:1' } });
  assert.deepEqual(bad, none);
  const old = goodScene();
  delete old.players[0].items;
  delete old.players[0].cape;
  old.players[0].face = { expression: 'wink' }; // from before expressions were removed
  assert.deepEqual(cleanScene(old).players[0].items, none.items);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const [prefix, ranges] of [['i', ITEM_RANGES], ['c', CAPE_RANGES]]) {
    for (const [key, [min, max]] of Object.entries(ranges)) assert.ok(html.includes(`id="${prefix}-${key}" type="range" min="${min}" max="${max}"`), key);
  }
});

test('world data is checked, and particles repeat for the same seed', () => {
  assert.deepEqual(cleanWorld(undefined), emptyWorld());
  const bad = cleanWorld({ ground: 'toString', props: [{ type: 'constructor' }, { type: 'tree', x: 1e9, size: 'big' }, null], particles: { type: 'x', amount: 1e9 }, outline: { color: 'url(x)', width: -5 } });
  assert.deepEqual(bad.props, [{ type: 'tree', x: 80, z: 0, y: 0, turn: 0, size: 100 }]);
  assert.deepEqual([bad.ground, bad.particles.type, bad.particles.amount, bad.outline.color, bad.outline.width], ['none', 'none', 200, '#ffffff', 0]);
  assert.equal(cleanWorld({ props: Array(99).fill(newProp('rock')) }).props.length, MAX_PROPS);
  const area = { x: 0, z: 0, radius: 30 };
  const places = particlePlaces({ amount: 50, seed: 3 }, area);
  assert.deepEqual(places, particlePlaces({ amount: 50, seed: 3 }, area));
  assert.notDeepEqual(places, particlePlaces({ amount: 50, seed: 4 }, area));
  assert.ok(places.every(p => p.y > 0 && p.y < 50 && Math.abs(p.x) <= 39 && Math.abs(p.z) <= 22));
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const [prefix, ranges] of [['w', PROP_RANGES], ['q', PARTICLE_RANGES], ['o', OUTLINE_RANGES]]) {
    for (const [name, [min, max]] of Object.entries(ranges)) assert.ok(html.includes(`id="${prefix}-${name}" type="range" min="${min}" max="${max}"`), name);
  }
  const old = goodScene();
  delete old.world;
  assert.deepEqual(cleanScene(old).world, emptyWorld());
});

test('every template is a valid scene and keeps the skins in order', () => {
  const png = letter => ({ png: `data:image/png;base64,${letter.repeat(8)}`, slim: false });
  const mine = goodScene();
  mine.skins = [png('A'), png('B')];
  mine.players = [{ ...mine.players[0], name: 'first', skin: 0 }, { ...mine.players[0], name: 'second', skin: 1 }];
  const sample = png('C');
  assert.equal(Object.keys(TEMPLATES).length, 10);
  for (const [name, t] of Object.entries(TEMPLATES)) {
    assert.ok(t.shot in SHOTS && t.shape in SHAPES && t.light in LIGHTS, name);
    for (const slot of t.players) assert.ok(slot.pose?.head, `${name} names a pose that does not exist`);
    const built = templateScene(name, mine, sample);
    const clean = cleanScene(JSON.parse(JSON.stringify(built)));
    assert.equal(clean.players.length, t.players.length, name);
    // nothing was silently dropped or clamped
    assert.deepEqual(clean.world, built.world, name);
    clean.players.forEach((p, i) => {
      assert.deepEqual(p.items, built.players[i].items, name);
      assert.deepEqual([p.x, p.z, p.turn], [built.players[i].x, built.players[i].z, built.players[i].turn], name);
      assert.equal(clean.skins[p.skin].png, (mine.skins[i] ?? sample).png, name);
    });
    assert.equal(clean.background, built.background, name);
  }
  assert.equal(templateScene('squad', mine, sample).players.length, 3);
  const four = { ...mine, players: Array(4).fill(mine.players[0]) };
  assert.equal(templateScene('squad', four, sample).players.length, 4);
});
