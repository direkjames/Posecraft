import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { JOINTS, PRESETS, POSE_GROUPS, DUOS, stickFigure, standing, clamp, mirrored, randomPose } from './pose.js';
import { ITEMS } from './props.js';
import { loadTextures } from './textures.js';
import { GROUNDS, PROPS, PARTICLES, MAX_PROPS, emptyWorld, newProp, cleanWorld } from './world.js';
import { createWorldView } from './worldview.js';
import { paintScenery } from './scenery.js';
import { TEMPLATES, templateScene } from './templates.js';
import { LIMIT, loadList, storeList } from './saved.js';
import { fetchSkin } from './lookup.js';
import '@fontsource/bricolage-grotesque/latin-700.css';
import { buildRig } from './rig.js';
import { MAX_PLAYERS, PLACE, clampPlace, freeSpot, newPlayer, noGear, snapshot, signature, bounds } from './cast.js';
import { readSkin, skinTexture, placeholderSkin } from './skin.js';
import { createStudio } from './studio.js';
import { BACKGROUNDS, DEFAULT_LOOK, GROUPS, LIGHTS } from './presets.js';
import { SHOTS, SIDES, HEIGHTS, LENSES, SHAPES, pictureSize, cleanCamera } from './camera.js';
import { MAX_FILE, VERSION, cleanGear, parse, cleanScene, cleanBackup, backup, conflicts, merge } from './scene.js';
import { readScene, writeScene } from './store.js';
import './style.css';

const $ = s => document.querySelector(s);

// pictures for buttons, made by tools/make-thumbs.mjs; the ones showing game textures stay out of git (src/mc/)
const thumbFiles = import.meta.glob(['./thumbs/*.webp', './mc/thumbs/*.webp'], { eager: true, query: '?url', import: 'default' });
const thumbs = Object.fromEntries(Object.entries(thumbFiles).map(([path, url]) => [path.replace(/^.*\/|\.webp$/g, ''), url]));
const slug = name => name.replaceAll(' ', '-');
const thumb = name => (thumbs[name] ? Object.assign(new Image(), { src: thumbs[name], alt: '', loading: 'lazy' }) : null);

// ---- theme ----
const dark = matchMedia('(prefers-color-scheme: dark)');
let themeChoice = 'light';
try { themeChoice = localStorage.getItem('theme') || 'light'; } catch { /* storage blocked */ }
function setTheme(t) {
  themeChoice = t;
  document.documentElement.dataset.theme = t === 'system' ? (dark.matches ? 'dark' : 'light') : t;
  document.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
  try { localStorage.setItem('theme', t); } catch { /* storage blocked */ }
}
document.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => setTheme(b.dataset.t); });
dark.addEventListener('change', () => setTheme(themeChoice));
setTheme(themeChoice);

// ---- scene ----
const stage = $('.stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
} catch (e) {
  $('#msg').textContent = 'This browser cannot show 3D (WebGL is off or unsupported).';
  throw e;
}
const canvas = renderer.domElement;
canvas.setAttribute('aria-label', '3D preview of your picture. Use the part list and sliders to pose without a mouse.');
canvas.setAttribute('role', 'img');
canvas.tabIndex = 0; // arrow keys move the camera
stage.prepend(canvas);

const scene = new THREE.Scene();
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.3 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const camera = new THREE.PerspectiveCamera(27, 16 / 9, 0.5, 6000);
const studio = createStudio(renderer, scene, camera);
const view3d = createWorldView(scene);
let world = emptyWorld();
let activeProp = 0;

// A quick frame while things move; once they rest, samples pile up into the finished look.
let dirty = true, running = false, busy = false, sample = 0, restedAt = 0;

let focusPoint = null;

// the cast, and which of them the panels are editing
let players = [];
let active = 0;
const me = () => players[active];

function headCentre() {
  const p = me();
  p.holder.updateWorldMatrix(true, true);
  return p.rig.head.localToWorld(new THREE.Vector3(0, 4, 0));
}

function render() {
  dirty = true;
  scheduleSave();
  if (!running && !busy) { running = true; requestAnimationFrame(loop); }
}

function highlight(on) {
  for (const p of players) {
    for (const mesh of p.rig.meshes) mesh.material.emissive.set(on && p === me() && mesh.userData.joint === selected ? '#4a1a10' : '#000000');
  }
}

function loop(now) {
  if (busy) { running = false; return; }
  if (dirty) {
    dirty = false;
    sample = 0;
    restedAt = now;
    highlight(true);
    studio.view.focus.copy(focusPoint ?? headCentre());
    studio.accumulate(null);
    studio.present();
  } else if (now - restedAt > 500) {
    highlight(false);
    studio.accumulate(sample++);
    if (sample < studio.samples) studio.accumulate(sample++);
    if (sample >= 8) studio.present(); // the first few alone look harsh
    if (sample >= studio.samples) { running = false; return; }
  }
  requestAnimationFrame(loop);
}

// ---- state ----
const sample0 = placeholderSkin();
let committed = { cast: [], world: emptyWorld() };
const history = [];
let selected = 'rElbow';
let limited = true;
let nextId = 1;

// decoded copies of the pictures stored inside items and capes, by their data URL
const pictures = new Map();

/** Reads a small PNG into a canvas and remembers it. Throws with a message for the player. */
async function addPicture(url, fits, wrong) {
  if (!pictures.has(url)) {
    let image;
    try { image = await imageFrom(url); } catch { throw new Error('That PNG could not be opened. Try another file.'); }
    if (!fits(image)) throw new Error(wrong);
    pictures.set(url, scaled(image, image.width, image.height));
  }
}
const capeFits = image => image.width === 64 && image.height === 32;
const itemFits = image => image.width <= 64 && image.height <= 64;

// textures copied from your jar; null until loaded (or when they are missing)
let art = null;

/** Builds, moves and poses the 3D objects so they match the cast. */
function refresh() {
  for (const p of players) {
    if (!p.holder) {
      p.holder = new THREE.Group();
      scene.add(p.holder);
    }
    if (p.built?.skin !== p.skin || p.built.solid !== p.solid) {
      if (p.rig) { p.holder.remove(p.rig.root); p.rig.dispose(); }
      p.rig = buildRig(skinTexture(p.skin.canvas), p.skin, { solid: p.solid });
      p.holder.add(p.rig.root);
      p.built = { skin: p.skin, solid: p.solid };
      p.posed = null;
    }
    for (const side of ['r', 'l']) {
      const item = p.items[side], key = JSON.stringify(item);
      if (p.built[side] !== key) {
        p.rig.setItem(side, item, item?.type === 'custom' ? pictures.get(item.png) : art);
        p.built[side] = key;
        p.posed = null; // the shield is placed while posing
      }
    }
    const cape = JSON.stringify(p.cape);
    if (p.built.cape !== cape) {
      p.rig.setCape(p.cape, p.cape && pictures.get(p.cape.png));
      p.built.cape = cape;
    }
    for (const mesh of p.rig.meshes) mesh.userData.player = p.id;
    p.holder.position.set(p.x, p.lift, p.z);
    p.holder.rotation.y = THREE.MathUtils.degToRad(p.turn);
    p.holder.scale.setScalar(p.size / 100);
    p.holder.visible = !p.hidden;
    const posed = JSON.stringify(p.pose);
    if (p.posed !== posed) {
      p.rig.apply(p.pose);
      p.posed = posed;
    }
  }
  syncWorld();
  render();
}

// ground, props, particles and outline follow the world data
function syncWorld() {
  const area = bounds(players);
  view3d.sync(world, area);
  // shadows reach the props as well as the cast
  const reach = Math.max(area.radius, ...world.props.map(p => Math.hypot(p.x - area.x, p.z - area.z) + 30));
  studio.setBounds({ ...area, radius: Math.min(100, reach) });
  Object.assign(studio.outline, world.outline);
  // the ground takes the shadows itself
  floor.visible = $('#floor').checked && !view3d.hasGround;
}

function discard(p) {
  scene.remove(p.holder);
  p.rig.dispose();
}

const current = () => ({ cast: snapshot(players), world: structuredClone(world) });
const key = state => signature(state.cast) + JSON.stringify(state.world);

function commit() {
  const now = current();
  if (key(now) !== key(committed)) {
    history.push(committed);
    if (history.length > 100) history.shift();
    committed = now;
  }
  $('#undo').disabled = !history.length;
}

// ---- the cast ----
function face(skin) {
  const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
  const g = c.getContext('2d');
  g.drawImage(skin.canvas, 8, 8, 8, 8, 0, 0, 8, 8);
  g.drawImage(skin.canvas, 40, 8, 8, 8, 0, 0, 8, 8); // hat layer
  return c;
}

function showCast() {
  $('#cast').replaceChildren(...players.map((p, i) => {
    const row = document.createElement('li');
    const pick = Object.assign(document.createElement('button'), { type: 'button', title: p.name, onclick: () => setActive(i) });
    pick.setAttribute('aria-pressed', i === active);
    pick.setAttribute('aria-label', p.hidden ? `${p.name}, hidden` : p.name);
    pick.classList.toggle('off', p.hidden);
    pick.append(face(p.skin), Object.assign(document.createElement('span'), { textContent: p.name }));
    row.append(pick);
    return row;
  }));
  $('#add-player').disabled = $('#copy-player').disabled = players.length >= MAX_PLAYERS;
  $('#hide-player').textContent = me().hidden ? 'Show' : 'Hide';
  $('#remove-player').disabled = players.length === 1;
}
$('#hide-player').onclick = () => { me().hidden = !me().hidden; showCast(); refresh(); commit(); };
$('#remove-player').onclick = () => removePlayer(active);

// everything in the panels that belongs to one player
function showPlayer() {
  const p = me();
  for (const b of document.querySelectorAll('[data-arm]')) {
    b.setAttribute('aria-pressed', (b.dataset.arm === 'slim') === p.skin.slim);
    b.disabled = p.skin.legacy; // old skins are always classic
  }
  $('#solid').checked = p.solid;
  for (const input of document.querySelectorAll('[data-place]')) {
    input.value = p[input.dataset.place];
    $(`#${input.id}-out`).textContent = `${input.value}${input.dataset.unit}`;
  }
  select(selected);
  showGear();
  showPartners();
}

function setActive(i) {
  active = i;
  focusPoint = null;
  showCast();
  showPlayer();
}

function addPlayer(from) {
  if (players.length >= MAX_PLAYERS) return;
  const values = from
    ? { ...structuredClone({ items: from.items, cape: from.cape }), skin: from.skin, solid: from.solid, pose: structuredClone(from.pose), turn: from.turn, size: from.size, lift: from.lift }
    : { skin: sample0, pose: standing() };
  let number = 1;
  while (players.some(p => p.name === `Player ${number}`)) number++;
  players.push(newPlayer(nextId++, { ...values, name: `Player ${number}`, x: freeSpot(players) }));
  active = players.length - 1;
  refresh();
  setActive(active);
  commit();
  frameShot('full'); // so the newcomer is in the picture
}
$('#add-player').onclick = () => addPlayer();
$('#copy-player').onclick = () => addPlayer(me());

function removePlayer(i) {
  const [gone] = players.splice(i, 1);
  discard(gone);
  if (active >= i && active > 0) active--;
  refresh();
  setActive(active);
  commit();
  $('#cast-msg').textContent = `Removed ${gone.name}. Undo brings them back.`;
}

for (const input of document.querySelectorAll('[data-place]')) {
  const key = input.dataset.place;
  input.oninput = () => {
    me()[key] = clampPlace(key, Number(input.value));
    $(`#${input.id}-out`).textContent = `${input.value}${input.dataset.unit}`;
    refresh();
  };
  input.onchange = commit;
}

function setSkin(skin, name) {
  me().skin = skin;
  if (name) me().name = name.slice(0, 24);
  refresh();
  showCast();
  showPlayer();
  commit();
}
$('#solid').onchange = e => { me().solid = e.target.checked; refresh(); commit(); };

// ---- joint panel ----
const part = $('#part');
for (const [id, j] of Object.entries(JOINTS)) part.add(new Option(j.label, id));

function select(id) {
  selected = id;
  part.value = id;
  const box = $('#sliders');
  box.replaceChildren(...JOINTS[id].axes.map(a => {
    const [min, max] = limited ? [a.min, a.max] : a.free;
    const label = document.createElement('label');
    label.innerHTML = `<span class="row">${a.label}<output></output></span><input type="range" min="${min}" max="${max}" data-key="${a.key}">`;
    const input = label.querySelector('input');
    input.value = me().pose[id][a.key];
    label.querySelector('output').textContent = `${me().pose[id][a.key]}°`;
    input.oninput = () => { me().pose[id][a.key] = Number(input.value); label.querySelector('output').textContent = `${input.value}°`; refresh(); };
    input.onchange = commit;
    return label;
  }));
  render();
}

// says what was picked, only when the player picked it
function announce() {
  $('.tag').textContent = `${players.length > 1 ? me().name + ': ' : ''}${JOINTS[selected].label} selected`;
}

function syncSliders() {
  for (const input of document.querySelectorAll('#sliders input')) {
    input.value = me().pose[selected][input.dataset.key];
    input.parentElement.querySelector('output').textContent = `${input.value}°`;
  }
}

function setPose(next) {
  me().pose = next;
  syncSliders();
  refresh();
}

part.onchange = () => { select(part.value); announce(); };
$('#limits').onchange = e => {
  limited = e.target.checked;
  if (limited) {
    for (const p of players) {
      for (const [id, values] of Object.entries(p.pose)) for (const k in values) values[k] = clamp(id, k, values[k]);
    }
    refresh();
    commit();
  }
  select(selected);
};
$('#undo').onclick = () => {
  if (!history.length) return;
  committed = history.pop();
  // keep the 3D objects of players who are still there
  const old = new Map(players.map(p => [p.id, p]));
  players = snapshot(committed.cast).map(values => Object.assign(old.get(values.id) ?? {}, values));
  world = structuredClone(committed.world);
  for (const [id, p] of old) if (!players.some(x => x.id === id)) discard(p);
  // a player brought back needs new objects
  for (const p of players) if (!old.has(p.id)) p.built = p.holder = p.rig = null;
  active = Math.min(active, players.length - 1);
  refresh();
  setActive(active);
  showWorld();
  $('#undo').disabled = !history.length;
  $('#cast-msg').textContent = '';
};
$('#mirror').onclick = () => { setPose(mirrored(me().pose)); commit(); };
$('#stand').onclick = () => { setPose(standing()); commit(); };

// ---- drag to pose ----
// These listeners are added before OrbitControls so they can switch it off when a body part is hit.
const ray = new THREE.Raycaster();
let drag = null;
let orbit;
let moving = false; // the Move button: drags slide the camera instead of posing
let placing = false; // the Place button: drags slide a player along the floor

const DRAG = { // joint kind -> [horizontal axis, vertical axis]
  head: ['turn', 'nod'], body: ['turn', 'lean'], waist: ['side', 'bend'],
  Arm: ['out', 'forward'], Leg: ['out', 'forward'], Elbow: [null, 'bend'], Knee: [null, 'bend'],
};

function hit(e) {
  const r = canvas.getBoundingClientRect();
  const aimed = camera.quaternion.clone();
  camera.rotateZ(THREE.MathUtils.degToRad(studio.view.roll));
  camera.updateMatrixWorld();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  camera.quaternion.copy(aimed);
  camera.updateMatrixWorld();
  const meshes = players.filter(p => !p.hidden).flatMap(p => p.rig.meshes);
  // skip see-through pixels of the outer layer
  return ray.intersectObjects(meshes, false).find(h => {
    if (!h.object.material.alphaTest || h.object.userData.prop) return true;
    const { canvas: image } = players.find(p => p.id === h.object.userData.player).skin;
    const x = Math.min(63, Math.floor(h.uv.x * 64)), y = Math.min(image.height - 1, Math.floor(h.uv.y * image.height));
    return image.getContext('2d').getImageData(x, y, 1, 1).data[3] > 127;
  });
}

// skin pixels of floor per screen pixel at that distance, along the camera's own right
const stepAt = point => ({
  step: (2 * camera.position.distanceTo(point) * halfTan()) / canvas.clientHeight,
  across: new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize(),
});

function hitProp(e) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  return ray.intersectObjects(view3d.propMeshes(), false)[0];
}

function cancelDrag() {
  if (drag.thing !== undefined) Object.assign(world.props[drag.thing], drag.slide);
  else if (drag.slide) Object.assign(me(), drag.slide);
  else me().pose[drag.id] = drag.start;
  drag = null;
  syncSliders();
  showPlayer();
  refresh();
}

canvas.addEventListener('pointerdown', e => {
  if (busy) return;
  if (drag) {
    // a second finger means they wanted to move or zoom: take back the accidental change
    if (e.pointerType === 'touch') cancelDrag();
    return;
  }
  if (e.button !== 0) return;
  // Shift, Ctrl or the Move button hand the drag to the camera, even over the character
  const free = !moving && !e.shiftKey && !e.ctrlKey && !e.metaKey;
  const h = free && hit(e);
  const thing = free && placing && hitProp(e);
  if (thing && (!h || thing.distance < h.distance)) {
    orbit.enabled = false;
    activeProp = thing.object.userData.prop;
    showWorld();
    canvas.setPointerCapture(e.pointerId);
    const prop = world.props[activeProp];
    drag = { thing: activeProp, pointer: e.pointerId, x: e.clientX, y: e.clientY, slide: { x: prop.x, z: prop.z }, point: thing.point, ...stepAt(thing.point) };
    return;
  }
  orbit.enabled = !h;
  if (!h) return;
  const id = h.object.userData.joint;
  const who = players.findIndex(p => p.id === h.object.userData.player);
  selected = id;
  setActive(who);
  announce();
  canvas.setPointerCapture(e.pointerId);
  drag = { id, pointer: e.pointerId, x: e.clientX, y: e.clientY, start: { ...me().pose[id] }, point: h.point };
  if (placing) {
    drag.slide = { x: me().x, z: me().z };
    // skin pixels of floor per screen pixel at that distance, along the camera's own right and forward
    Object.assign(drag, stepAt(h.point));
  }
});

canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointer) return;
  if (drag.slide) {
    // dragging down brings the player closer; a plane intersection would leap at low camera angles
    const right = (e.clientX - drag.x) * drag.step, near = (e.clientY - drag.y) * drag.step;
    const { x, z } = drag.across;
    const nx = drag.slide.x + x * right - z * near, nz = drag.slide.z + z * right + x * near;
    if (drag.thing !== undefined) {
      const clip = v => Math.round(Math.min(80, Math.max(-80, v)));
      Object.assign(world.props[drag.thing], { x: clip(nx), z: clip(nz) });
      showWorld();
    } else {
      me().x = clampPlace('x', nx);
      me().z = clampPlace('z', nz);
      showPlayer();
    }
    refresh();
    return;
  }
  const { id, start } = drag;
  const values = me().pose[id];
  const kind = DRAG[id] ? id : id.slice(1);
  const [hKey, vKey] = DRAG[kind];
  // seen from behind the player, left and right swap
  const front = Math.cos(orbit.getAzimuthalAngle() - THREE.MathUtils.degToRad(me().turn)) >= 0 ? 1 : -1;
  const dx = (e.clientX - drag.x) * 0.6 * front, dy = (e.clientY - drag.y) * 0.6;
  if (hKey) {
    const flip = (kind === 'Arm' || kind === 'Leg') && id[0] === 'r' ? -1 : 1;
    values[hKey] = clamp(id, hKey, start[hKey] + dx * flip, limited);
  }
  // dragging down nods/leans/bends forward for head, body and waist; dragging up raises limbs
  const down = kind === 'head' || kind === 'body' || kind === 'waist';
  values[vKey] = clamp(id, vKey, start[vKey] + (down ? dy : -dy), limited);
  syncSliders();
  refresh();
});

for (const type of ['pointerup', 'pointercancel']) {
  canvas.addEventListener(type, e => {
    if (!drag || e.pointerId !== drag.pointer) return;
    // a tap (no real movement) with depth of field on picks what stays sharp
    if (studio.view.blur > 0 && drag.thing === undefined && type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) {
      focusPoint = drag.point.clone();
      $('#focus-msg').textContent = `Focus is on the ${JOINTS[drag.id].label.toLowerCase()}.`;
      render();
    }
    drag = null;
    orbit.enabled = true;
    commit();
  });
}

orbit = new OrbitControls(camera, canvas);
orbit.listenToKeyEvents(canvas);
orbit.keyPanSpeed = 24;
const HINTS = {
  pose: 'Drag a body part to pose it. Drag the background to look around.',
  place: 'Drag a player or a prop to slide it along the floor.',
  camera: 'Drag to move the camera. Scroll or pinch to zoom.',
};
function setTool(move, place) {
  moving = move;
  placing = place;
  $('#pose-tool').setAttribute('aria-pressed', !moving && !placing);
  $('#move').setAttribute('aria-pressed', moving);
  $('#place').setAttribute('aria-pressed', placing);
  $('.tag').textContent = moving ? HINTS.camera : placing ? HINTS.place : HINTS.pose;
  orbit.mouseButtons.LEFT = moving ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  orbit.touches.ONE = moving ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  canvas.style.cursor = moving ? 'move' : placing ? 'grab' : '';
}
$('#pose-tool').onclick = () => setTool(false, false);
$('#move').onclick = () => setTool(true, false);
$('#place').onclick = () => setTool(false, true);
orbit.minDistance = 4;
orbit.maxDistance = 2500;
orbit.maxPolarAngle = Math.PI * 0.8;
orbit.addEventListener('change', render);

// ---- camera ----
let shape = '16:9';
// focal length on a 24 mm tall frame
const lensFov = mm => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm));
const halfTan = () => Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);

const direction = (azimuth, elevation) => {
  const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
};

// where the camera is now, in the same terms
function angles() {
  const v = camera.position.clone().sub(orbit.target).normalize();
  return { azimuth: THREE.MathUtils.radToDeg(Math.atan2(v.x, v.z)), elevation: THREE.MathUtils.radToDeg(Math.asin(v.y)) };
}

function place(target, distance, azimuth, elevation) {
  orbit.target.copy(target);
  camera.position.copy(direction(azimuth, elevation)).multiplyScalar(distance).add(target);
  orbit.update();
  render();
}

/** Frames a shot size, from the current angle unless one is given. */
function frameShot(name, { azimuth, elevation } = angles()) {
  let { height, width, drop } = SHOTS[name];
  let target;
  if (name === 'full') {
    // fit the whole visible cast, whatever their poses are doing
    const box = new THREE.Box3();
    for (const p of players.filter(x => !x.hidden)) {
      p.holder.updateWorldMatrix(true, true);
      box.union(new THREE.Box3().setFromObject(p.holder, true));
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-8, 0, -4), new THREE.Vector3(8, 32, 4));
    const size = box.getSize(new THREE.Vector3());
    target = box.getCenter(new THREE.Vector3());
    height = Math.max(24, size.y * 1.18);
    width = Math.max(size.x, size.z) * 1.15;
  } else {
    // the selected player, at their size
    const scale = me().size / 100;
    height *= scale;
    width *= scale;
    target = headCentre();
    target.y -= drop * scale;
  }
  place(target, Math.max(height, width / camera.aspect) / (2 * halfTan()), azimuth, elevation);
}

// turns the camera around what it is looking at
function turnTo(change) {
  const now = { ...angles(), ...change };
  place(orbit.target.clone(), camera.position.distanceTo(orbit.target), now.azimuth, now.elevation);
}

const fullBody = () => {
  setRoll(0);
  frameShot('full', { azimuth: 0, elevation: 4 });
};
const closeUp = () => frameShot('close', { azimuth: -32, elevation: -8 });
$('#view').onclick = fullBody;

function setLens(mm) {
  const before = halfTan();
  camera.fov = lensFov(mm);
  camera.updateProjectionMatrix();
  // move so the character stays the same size
  camera.position.sub(orbit.target).multiplyScalar(before / halfTan()).add(orbit.target);
  orbit.update();
  $('#lens').value = mm;
  $('#lens-out').textContent = `${mm} mm`;
  pressed('[data-lens]', b => Number(b.dataset.lens) === mm);
  render();
}
$('#lens').oninput = e => setLens(Number(e.target.value));

function setRoll(degrees) {
  studio.view.roll = degrees;
  $('#roll').value = degrees;
  $('#roll-out').textContent = `${degrees}°`;
  render();
}
$('#roll').oninput = e => setRoll(Number(e.target.value));

function setBlur(blur, shift = studio.view.shift) {
  studio.view.blur = blur;
  studio.view.shift = shift;
  $('#dof').value = blur;
  $('#dof-out').textContent = `${blur}%`;
  $('#focus').value = shift;
  $('#focus-out').textContent = shift;
  $('#focus-rows').hidden = !blur;
  blurPhoto(); // the background picture is behind everything, so it softens too
  render();
}
$('#dof').oninput = e => setBlur(Number(e.target.value));
$('#focus').oninput = e => setBlur(studio.view.blur, Number(e.target.value));
$('#focus-head').onclick = () => {
  focusPoint = null;
  $('#focus-msg').textContent = 'Focus is on the head. Tap the character to move it.';
  setBlur(studio.view.blur, 0);
};

function choices(box, entries, attribute, use) {
  for (const [key, label] of entries) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    button.dataset[attribute] = key;
    button.onclick = () => use(key);
    $(box).append(button);
  }
}
const labels = table => Object.entries(table).map(([key, item]) => [key, item.label]);
choices('#shots', labels(SHOTS), 'shot', name => frameShot(name));
choices('#sides', labels(SIDES), 'side', name => turnTo({ azimuth: SIDES[name].azimuth }));
choices('#heights', labels(HEIGHTS), 'angle', name => turnTo({ elevation: HEIGHTS[name].elevation }));
choices('#lenses', Object.entries(LENSES).map(([mm, name]) => [mm, `${mm} ${name}`]), 'lens', mm => setLens(Number(mm)));

$('#thirds').onchange = e => {
  $('#grid-lines').hidden = !e.target.checked;
};

const phone = matchMedia('(max-width: 860px)');
phone.addEventListener('change', () => resize());

function resize() {
  if (busy) return;
  const ratio = SHAPES[shape];
  // on phones the stage is as tall as the picture needs, with the tool buttons underneath
  const narrow = phone.matches;
  const room = narrow ? 60 : 0;
  if (narrow) stage.style.height = `${Math.round(Math.min(stage.clientWidth / ratio, innerHeight * 0.45)) + room}px`;
  else stage.style.height = '';
  const w = Math.floor(Math.min(stage.clientWidth, (stage.clientHeight - room) * ratio));
  const h = Math.floor(w / ratio);
  if (w < 1 || h < 1) return;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  // the grid is a guide laid over the picture; it is never part of the saved file
  Object.assign($('#grid-lines').style, {
    width: `${w}px`, height: `${h}px`,
    left: `${(stage.clientWidth - w) / 2}px`, top: `${(stage.clientHeight - room - h) / 2}px`,
  });
  studio.setSize(canvas.width, canvas.height, 4);
  camera.aspect = ratio;
  camera.updateProjectionMatrix();
  coverBackground();
  render();
}
new ResizeObserver(resize).observe(stage);

function pressed(selector, test) {
  for (const b of document.querySelectorAll(selector)) b.setAttribute('aria-pressed', test(b));
}

function setShape(next) {
  shape = next;
  pressed('[data-shape]', b => b.dataset.shape === shape);
  resize();
}
for (const b of document.querySelectorAll('[data-shape]')) b.onclick = () => setShape(b.dataset.shape);

// ---- background ----
let backgroundName = 'golden';
let photo = null; // the player's own picture, unblurred

function setBackground(name) {
  backgroundName = name;
  const colors = BACKGROUNDS[name]?.colors;
  const painted = name === 'photo' || BACKGROUNDS[name]?.scenery;
  studio.background.mode.value = painted ? 2 : colors ? 1 : 0;
  if (colors) {
    studio.background.colorA.value.set(colors[0]);
    studio.background.colorB.value.set(colors[1]);
  }
  pressed('[data-bg]', b => b.dataset.bg === name);
  $('#blur-row').hidden = !painted;
  if (painted) {
    coverBackground();
    blurPhoto();
  }
  $('#custom-row').hidden = name !== 'custom';
  canvas.classList.toggle('checker', name === 'clear');
  render();
}

const swatch = (css) => {
  const el = document.createElement('span');
  el.className = 'chip';
  el.style.background = css;
  return el;
};
const gradient = colors => (colors ? `linear-gradient(45deg, ${colors.join()})` : 'repeating-conic-gradient(#bbb 0 25%, #fff 0 50%) 0 0 / 10px 10px');

for (const [name, b] of Object.entries(BACKGROUNDS)) {
  const button = document.createElement('button');
  button.dataset.bg = name;
  button.append(swatch(gradient(b.colors)), b.label);
  button.onclick = () => setBackground(name);
  $('#backgrounds').append(button);
}
for (const [i, id] of ['#bg-a', '#bg-b'].entries()) {
  $(id).value = BACKGROUNDS.custom.colors[i];
  $(id).oninput = e => {
    BACKGROUNDS.custom.colors[i] = e.target.value;
    document.querySelector('[data-bg=custom] .chip').style.background = gradient(BACKGROUNDS.custom.colors);
    setBackground('custom');
  };
}

const scenery = new Map();
function backgroundPicture() {
  if (backgroundName === 'photo') return photo;
  if (!BACKGROUNDS[backgroundName]?.scenery) return null;
  if (!scenery.has(backgroundName)) scenery.set(backgroundName, paintScenery(backgroundName));
  return scenery.get(backgroundName);
}

function coverBackground() {
  const source = backgroundPicture();
  if (!source) return;
  const ratio = SHAPES[shape], image = source.width / source.height;
  studio.background.cover.value.set(Math.min(1, ratio / image), Math.min(1, image / ratio));
}

const scaled = (source, width, height) => {
  const c = Object.assign(document.createElement('canvas'), { width, height });
  c.getContext('2d').drawImage(source, 0, 0, width, height);
  return c;
};

// shrinking and growing in halves blurs smoothly in every browser
function blurPhoto() {
  const source = backgroundPicture();
  if (!source) return;
  const amount = Math.max(Number($('#blur').value), studio.view.blur * 0.7);
  const smallest = Math.max(12, source.width * (1 - amount / 100) ** 3);
  let image = source;
  const sizes = [];
  while (image.width / 2 >= smallest) {
    sizes.push([image.width, image.height]);
    image = scaled(image, Math.round(image.width / 2), Math.max(1, Math.round(image.height / 2)));
  }
  for (const [w, h] of sizes.reverse()) image = scaled(image, w, h);
  studio.background.picture.value?.dispose();
  const texture = new THREE.CanvasTexture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  studio.background.picture.value = texture;
  render();
}
$('#blur').oninput = e => { $('#blur-out').textContent = `${e.target.value}%`; blurPhoto(); };

$('#photo-button').onclick = () => $('#photo').click();
$('#photo').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) throw new Error('type');
    const bitmap = await createImageBitmap(file);
    const k = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    photo = scaled(bitmap, Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)));
    coverBackground();
    blurPhoto();
    setBackground('photo');
    $('#shot').textContent = '';
  } catch {
    $('#shot').textContent = 'That background could not be opened. Choose an image under 20 MB.';
  }
};

// ---- lighting ----
let lights = { ...LIGHTS.golden };
const SLIDERS = {
  brightness: '%', direction: '°', height: '°', strength: '%', glow: '%', ambient: '%', soft: '%',
  rimLeftPower: '%', rimRightPower: '%', extraDirection: '°', extraHeight: '°', extraStrength: '%',
  grade: '%', saturation: '%', grain: '%', vignette: '%',
};
const COLORS = ['color', 'sky', 'rimLeft', 'rimRight', 'extraColor'];

function showLights() {
  for (const [key, unit] of Object.entries(SLIDERS)) {
    $(`#l-${key}`).value = lights[key];
    $(`#l-${key}-out`).textContent = `${lights[key]}${unit}`;
  }
  for (const key of COLORS) $(`#l-${key}`).value = lights[key];
  $('#l-extra').checked = lights.extra;
  $('#extra-rows').hidden = !lights.extra;
  studio.setLights(lights);
  render();
}

function showGroup(group) {
  pressed('[data-group]', b => b.dataset.group === group);
  for (const b of document.querySelectorAll('[data-light]')) b.hidden = LIGHTS[b.dataset.light].group !== group;
}

let lookName = 'golden';

function setLightPreset(name) {
  lookName = name;
  lights = { ...LIGHTS[name] };
  pressed('[data-light]', b => b.dataset.light === name);
  showGroup(lights.group);
  showLights();
  // a picture or scenery the player chose stays
  if (backgroundName !== 'clear' && backgroundName !== 'photo' && !BACKGROUNDS[backgroundName]?.scenery) setBackground(lights.background);
}

for (const group of GROUPS) {
  const button = Object.assign(document.createElement('button'), { textContent: group, onclick: () => showGroup(group) });
  button.dataset.group = group;
  $('#light-groups').append(button);
}
for (const [name, l] of Object.entries(LIGHTS)) {
  const button = document.createElement('button');
  button.dataset.light = name;
  // a tiny picture of the look: its background, both rims and the main light
  // without a rendered picture: a tiny drawing of the background, both rims and the main light
  button.append(thumb(`light-${name}`) ?? swatch(`radial-gradient(circle at 50% 55%, ${l.color} 0 24%, transparent 27%),
    linear-gradient(90deg, ${l.rimLeft} 0 8%, transparent 32% 68%, ${l.rimRight} 92%), ${gradient(BACKGROUNDS[l.background].colors)}`), l.label);
  button.onclick = () => setLightPreset(name);
  $('#lights').append(button);
}
for (const key of Object.keys(SLIDERS)) {
  $(`#l-${key}`).oninput = e => { lights[key] = Number(e.target.value); showLights(); };
}
for (const key of COLORS) {
  $(`#l-${key}`).oninput = e => { lights[key] = e.target.value; showLights(); };
}
$('#l-extra').onchange = e => { lights.extra = e.target.checked; showLights(); };
$('#floor').onchange = () => { refresh(); };

// the look from the sample pictures in one click
$('#profile').onclick = () => {
  setPose(standing());
  commit();
  setBackground('golden');
  setLightPreset('golden');
  setShape('1:1');
  setLens(85);
  closeUp();
};

// ---- take picture ----
let size = 1440;
for (const b of document.querySelectorAll('[data-size]')) {
  b.onclick = () => { size = Number(b.dataset.size); pressed('[data-size]', x => x === b); };
}

function download(blob, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

async function takePicture() {
  if (busy) return;
  const [width, height] = pictureSize(shape, size);
  const button = $('#take'), status = $('#shot');
  if (Math.max(width, height) > studio.maxSize) {
    status.textContent = 'This device cannot make a picture that big. Choose a smaller size.';
    return;
  }
  busy = true;
  for (const el of document.querySelectorAll('main, header')) el.inert = true;
  try {
    const gl = renderer.getContext();
    gl.getError();
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    studio.setSize(width, height, 0);
    highlight(false);
    const total = studio.samples * 2;
    for (let i = 0; i < total; i++) {
      studio.accumulate(i);
      if (i % 4 === 3) {
        button.textContent = `Taking picture ${Math.round((i / total) * 100)}%`;
        studio.present();
        await new Promise(r => setTimeout(r));
        if (gl.isContextLost() || gl.getError() === gl.OUT_OF_MEMORY) throw new Error('memory');
      }
    }
    studio.present();
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('blob');
    const name = `posecraft-${width}x${height}.png`;
    download(blob, name);
    status.textContent = `Saved ${name} to your downloads.`;
  } catch (e) {
    console.warn(e);
    status.textContent = 'The picture could not be made at this size. Try a smaller one.';
  } finally {
    busy = false;
    for (const el of document.querySelectorAll('main, header')) el.inert = false;
    button.textContent = 'Take picture';
    resize();
  }
}
$('#take').onclick = takePicture;

// ---- preset and saved poses ----
function usePose(next) {
  setPose(structuredClone(next));
  commit();
}
let poseGroup = 'Basic';

function poseButton(name, pose, onclick) {
  const button = Object.assign(document.createElement('button'), { type: 'button', onclick });
  button.dataset.pose = name;
  button.innerHTML = `<svg viewBox="0 0 36 44" aria-hidden="true"><path d="${stickFigure(pose)}"/></svg><span></span>`;
  button.lastChild.textContent = name;
  const picture = thumb(`${poseGroup === 'Duo' ? 'duo' : 'pose'}-${slug(name)}`);
  if (picture) button.firstChild.replaceWith(picture);
  return button;
}

function showPoses(group) {
  poseGroup = group;
  pressed('[data-pose-group]', b => b.dataset.poseGroup === group);
  $('#poses').replaceChildren(...(group === 'Duo'
    ? Object.entries(DUOS).map(([name, duo]) => poseButton(name, duo.poses[0], () => useDuo(duo)))
    : Object.keys(POSE_GROUPS[group]).map(name => poseButton(name, PRESETS[name], () => usePose(PRESETS[name])))));
  showPartners();
}

function showPartners() {
  const duo = poseGroup === 'Duo';
  $('#duo-row').hidden = !duo;
  if (!duo) return;
  const others = players.map((p, i) => [p, i]).filter(([, i]) => i !== active);
  const before = $('#partner').value;
  $('#partner').replaceChildren(...others.map(([p]) => new Option(p.name, p.id)));
  if (others.some(([p]) => String(p.id) === before)) $('#partner').value = before;
  $('#partner').disabled = !others.length;
  $('#add-partner').hidden = !!others.length;
  for (const b of document.querySelectorAll('#poses button')) b.disabled = !others.length;
}

function useDuo({ gap, turn, poses }) {
  const first = me(), second = players.find(p => String(p.id) === $('#partner').value);
  if (!second) return;
  // they stay around the middle of where they stood
  const x = clampPlace('x', (first.x + second.x) / 2), z = clampPlace('z', (first.z + second.z) / 2);
  [first, second].forEach((p, i) => {
    Object.assign(p, { pose: structuredClone(poses[i]), turn: turn[i], z, x: clampPlace('x', x + (i ? gap : -gap) / 2), hidden: false });
  });
  refresh();
  showCast();
  showPlayer();
  commit();
  frameShot('full');
}

for (const group of [...Object.keys(POSE_GROUPS), 'Duo']) {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: group, onclick: () => showPoses(group) });
  button.dataset.poseGroup = group;
  $('#pose-groups').append(button);
}
$('#add-partner').onclick = () => {
  const first = active;
  addPlayer();
  setActive(first);
};

// ---- items ----
let hand = 'r';
const itemChoices = [['none', 'None'], ...Object.entries(ITEMS).map(([key, i]) => [key, i.label]), ['custom', 'Your own…']];
choices('#items', itemChoices, 'item', type => {
  if (type === 'custom') $('#item-file').click();
  else setItem(type === 'none' ? null : { type });
});
// item buttons show the game's own pictures, once they have loaded
function itemIcons() {
  for (const b of document.querySelectorAll('[data-item]')) {
    const item = ITEMS[b.dataset.item];
    if (!item) continue;
    const name = b.dataset.item;
    const source = name === 'shield' ? art.shield_base_nopattern : name === 'torch' || name === 'block' ? art[name] : art[item.texture];
    if (!source) continue;
    // the shield and the block are sheets: take just their front
    const [x, y, w, h] = name === 'shield' ? [1, 1, 12, 22] : name === 'block' ? [0, 0, 16, 16] : [0, 0, source.width, source.height];
    const icon = Object.assign(document.createElement('canvas'), { width: w, height: h });
    icon.getContext('2d').drawImage(source, x, y, w, h, 0, 0, w, h);
    b.prepend(icon);
  }
}
loadTextures().catch(e => { console.warn(e); return null; }).then(found => {
  art = found;
  if (!art) $('#item-msg').textContent = 'Item textures are missing. Run "npm run textures" in the project, then reload.';
  view3d.setArt(art);
  if (art) itemIcons();
  if (!art) $('#world-msg').textContent = 'Ground and props need the textures: run "npm run textures", then reload.';
  for (const p of players) if (p.built) p.built.r = p.built.l = null;
  refresh();
});

function setItem(change) {
  me().items = { ...me().items, [hand]: change && { turn: 0, slide: 0, size: 100, ...change } };
  refresh();
  showGear();
  commit();
}

for (const b of document.querySelectorAll('[data-hand]')) {
  b.onclick = () => {
    hand = b.dataset.hand;
    pressed('[data-hand]', x => x === b);
    showGear();
  };
}
for (const key of ['turn', 'slide', 'size']) {
  $(`#i-${key}`).oninput = e => {
    me().items[hand][key] = Number(e.target.value);
    showGear();
    refresh();
  };
  $(`#i-${key}`).onchange = commit;
}

const urlOf = file => new Promise((resolve, reject) => {
  if (file.type !== 'image/png' || file.size > 140_000) {
    reject(new Error('Choose a PNG smaller than 140 KB.'));
    return;
  }
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('That file could not be read.'));
  reader.readAsDataURL(file);
});

// reads the chosen picture, checks it, then hands over its data URL
function onPicture(input, message, fits, wrong, use) {
  $(input).onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const url = await urlOf(file);
      await addPicture(url, fits, wrong);
      use(url);
      $(message).textContent = `Loaded ${file.name}.`;
    } catch (error) {
      $(message).textContent = error.message;
    }
  };
}
onPicture('#item-file', '#item-msg', itemFits, 'Items can be up to 64×64 pixels.', png => setItem({ type: 'custom', png }));

// ---- cape ----
function setCape(change) {
  me().cape = change && { mode: 'cape', lift: 12, spread: 30, ...me().cape, ...change };
  refresh();
  showGear();
  commit();
}
$('#cape-load').onclick = () => $('#cape-file').click();
$('#cape-remove').onclick = () => setCape(null);
onPicture('#cape-file', '#cape-msg', capeFits, 'Capes are 64×32 pixels.', png => setCape({ png }));
for (const b of document.querySelectorAll('[data-cape]')) b.onclick = () => setCape({ mode: b.dataset.cape });
for (const key of ['lift', 'spread']) {
  $(`#c-${key}`).oninput = e => {
    me().cape[key] = Number(e.target.value);
    showGear();
    refresh();
  };
  $(`#c-${key}`).onchange = commit;
}

// the Gear tab shows the selected player's things
function showGear() {
  const p = me();
  const item = p.items[hand];
  pressed('[data-item]', b => b.dataset.item === (item?.type ?? 'none'));
  $('#item-rows').hidden = !item;
  if (item) {
    for (const [key, unit] of [['turn', '°'], ['slide', ''], ['size', '%']]) {
      $(`#i-${key}`).value = item[key];
      $(`#i-${key}-out`).textContent = `${item[key]}${unit}`;
    }
  }
  $('#cape-rows').hidden = $('#cape-remove').hidden = !p.cape;
  if (p.cape) {
    pressed('[data-cape]', b => b.dataset.cape === p.cape.mode);
    $('#spread-row').hidden = p.cape.mode !== 'elytra';
    for (const key of ['lift', 'spread']) {
      $(`#c-${key}`).value = p.cape[key];
      $(`#c-${key}-out`).textContent = `${p.cape[key]}°`;
    }
  }
}
showPoses('Basic');
$('#random').onclick = () => usePose(randomPose());

let storage = null;
try { storage = window.localStorage; } catch { /* storage blocked */ }

/** A named list the player can save to, use and delete from. current() returns the value to save. */
function savedList({ kind, noun, list, form, input, message, current, use }) {
  let items = storage ? loadList(storage, kind) : [];
  const say = text => { $(message).textContent = text; };

  function show() {
    $(list).replaceChildren(...items.map((item, i) => {
      const row = document.createElement('li');
      const open = Object.assign(document.createElement('button'), { type: 'button', textContent: item.name, onclick: () => use(item[kind]) });
      const remove = Object.assign(document.createElement('button'), {
        type: 'button', textContent: 'Delete',
        onclick: () => { if (confirm(`Delete the ${noun} "${item.name}"?`)) keep(items.filter((_, k) => k !== i), 'Deleted.'); },
      });
      remove.setAttribute('aria-label', `Delete ${item.name}`);
      row.append(open, remove);
      return row;
    }));
  }

  function keep(next, text) {
    let stored = true;
    try {
      storeList(storage, kind, next);
      items = next;
      say(text);
    } catch {
      stored = false;
      say(`This browser would not store the ${noun}. Private windows often block it.`);
    }
    show();
    return stored;
  }

  $(form).onsubmit = e => {
    e.preventDefault();
    const name = $(input).value.trim() || `${noun[0].toUpperCase()}${noun.slice(1)} ${items.length + 1}`;
    const others = items.filter(p => p.name !== name);
    if (others.length >= LIMIT) {
      say(`You have ${LIMIT} saved. Delete one first.`);
      return;
    }
    keep([...others, { name, [kind]: current() }], `Saved "${name}".`);
    $(input).value = '';
  };
  show();
  return { get: () => items, set: next => keep(next, '') };
}

function currentCamera() {
  return cleanCamera({
    position: camera.position.toArray(), target: orbit.target.toArray(), lens: Number($('#lens').value),
    roll: studio.view.roll, blur: studio.view.blur, focus: studio.view.shift, shape,
  });
}

const savedPoses = savedList({
  kind: 'pose', noun: 'pose', list: '#saved', form: '#save', input: '#pose-name', message: '#pose-msg',
  current: () => structuredClone(me().pose), use: usePose,
});
const savedCameras = savedList({
  kind: 'camera', noun: 'camera', list: '#cameras', form: '#save-camera', input: '#camera-name', message: '#camera-msg',
  current: currentCamera,
  use: useCamera,
});

function useCamera(saved) {
  setShape(saved.shape);
  setLens(saved.lens);
  setRoll(saved.roll);
  setBlur(saved.blur, saved.focus);
  orbit.target.fromArray(saved.target);
  camera.position.fromArray(saved.position);
  orbit.update();
  render();
}

// ---- username lookup ----
$('#lookup').onsubmit = async e => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  $('#msg').textContent = 'Looking up…';
  try {
    const found = await fetchSkin($('#username').value);
    const next = await readSkin(found.blob);
    setSkin({ ...next, slim: !next.legacy && found.slim }, found.name);
    $('#msg').textContent = `Loaded ${found.name}'s skin.`;
  } catch (error) {
    $('#msg').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};

// ---- sections ----
for (const b of document.querySelectorAll('[data-show]')) {
  b.onclick = () => {
    $('main').dataset.tab = b.dataset.show;
    pressed('[data-show]', x => x === b);
    $('aside').scrollTop = 0;
  };
}
function showSub(name) {
  $('main').dataset.sub = name;
  pressed('[data-subshow]', b => b.dataset.subshow === name);
}
for (const b of document.querySelectorAll('[data-subshow]')) b.onclick = () => showSub(b.dataset.subshow);

// ---- menus ----
// popovers give closing and the keyboard for free; they only need putting next to their button
for (const menu of document.querySelectorAll('.menu')) {
  menu.addEventListener('toggle', e => {
    if (e.newState !== 'open') return;
    const from = document.querySelector(`[popovertarget="${menu.id}"]`).getBoundingClientRect();
    const below = from.bottom + 6;
    menu.style.left = `${Math.max(8, Math.min(from.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, below + menu.offsetHeight > innerHeight - 8 ? from.top - menu.offsetHeight - 6 : below)}px`;
  });
  // a choice closes its menu; the theme and size switches stay open to show what is chosen
  menu.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (button && !button.closest('.theme') && !button.dataset.template) menu.hidePopover();
  });
}

// hints and messages over the picture go away by themselves
for (const message of document.querySelectorAll('.toasts p, .tag')) {
  let timer = 0;
  new MutationObserver(() => {
    clearTimeout(timer);
    message.hidden = false;
    timer = setTimeout(() => { message.hidden = true; }, 7000);
  }).observe(message, { childList: true });
}

// ---- world ----
function changeWorld(change) {
  Object.assign(world, change);
  refresh();
  showWorld();
  commit();
}

choices('#grounds', Object.entries(GROUNDS), 'ground', ground => changeWorld({ ground }));
choices('#add-props', Object.entries(PROPS).map(([k, label]) => [k, `+ ${label}`]), 'addprop', type => {
  if (world.props.length >= MAX_PROPS) {
    $('#world-msg').textContent = `A scene holds up to ${MAX_PROPS} props.`;
    return;
  }
  // spread new ones out behind the cast
  const n = world.props.length;
  activeProp = n;
  changeWorld({ props: [...world.props, newProp(type, [18, -18, 32, -32, 0][n % 5], -18 - Math.floor(n / 5) * 18)] });
});

function showWorld() {
  pressed('[data-ground]', b => b.dataset.ground === world.ground);
  activeProp = Math.max(0, Math.min(activeProp, world.props.length - 1));
  $('#prop-list').replaceChildren(...world.props.map((p, i) => {
    const row = document.createElement('li');
    const pick = Object.assign(document.createElement('button'), { type: 'button', textContent: `${PROPS[p.type]} ${i + 1}`, onclick: () => { activeProp = i; showWorld(); } });
    pick.setAttribute('aria-pressed', i === activeProp);
    const remove = Object.assign(document.createElement('button'), {
      type: 'button', textContent: 'Remove', onclick: () => changeWorld({ props: world.props.filter((_, k) => k !== i) }),
    });
    remove.setAttribute('aria-label', `Remove ${PROPS[p.type]} ${i + 1}`);
    row.append(pick, remove);
    return row;
  }));
  const prop = world.props[activeProp];
  $('#prop-rows').hidden = !prop;
  if (prop) {
    for (const [name, unit] of [['x', ''], ['z', ''], ['y', ''], ['turn', '°'], ['size', '%']]) {
      $(`#w-${name}`).value = prop[name];
      $(`#w-${name}-out`).textContent = `${prop[name]}${unit}`;
    }
  }
  const { particles, outline } = world;
  pressed('[data-particle]', b => b.dataset.particle === particles.type);
  $('#particle-rows').hidden = particles.type === 'none';
  for (const [name, unit] of [['amount', ''], ['size', '%']]) {
    $(`#q-${name}`).value = particles[name];
    $(`#q-${name}-out`).textContent = `${particles[name]}${unit}`;
  }
  $('#o-width').value = outline.width;
  $('#o-width-out').textContent = outline.width ? `${outline.width}%` : 'Off';
  $('#o-color').value = outline.color;
  $('#o-shadow').checked = outline.shadow;
}

// a slider updates the picture while it moves and records one undo step when let go
function worldSlider(id, apply) {
  $(id).oninput = e => { apply(e.target); refresh(); showWorld(); };
  $(id).onchange = commit;
}
for (const name of ['x', 'z', 'y', 'turn', 'size']) {
  worldSlider(`#w-${name}`, input => {
    world.props = world.props.map((p, i) => (i === activeProp ? { ...p, [name]: Number(input.value) } : p));
  });
}
for (const name of ['amount', 'size']) worldSlider(`#q-${name}`, input => { world.particles = { ...world.particles, [name]: Number(input.value) }; });
worldSlider('#o-width', input => { world.outline = { ...world.outline, width: Number(input.value) }; });
worldSlider('#o-color', input => { world.outline = { ...world.outline, color: input.value }; });
$('#o-shadow').onchange = e => changeWorld({ outline: { ...world.outline, shadow: e.target.checked } });
choices('#particle-types', Object.entries(PARTICLES), 'particle', type => changeWorld({ particles: { ...world.particles, type } }));
$('#q-shuffle').onclick = () => changeWorld({ particles: { ...world.particles, seed: world.particles.seed + 1 } });
showWorld();

// ---- scenes, autosave and backups ----
let ready = false; // nothing is autosaved until the old scene has been read
let saveTimer = 0;
let lastSaved = '';
const dataUrls = new WeakMap(); // encoding a picture again on every change would be slow

function dataUrl(image, type) {
  if (!dataUrls.has(image)) dataUrls.set(image, image.toDataURL(type, 0.92));
  return dataUrls.get(image);
}

function capture() {
  const skins = [];
  const found = [];
  const list = players.map(p => {
    let index = found.indexOf(p.skin);
    if (index < 0) {
      index = found.push(p.skin) - 1;
      skins.push({ png: dataUrl(p.skin.canvas, 'image/png'), slim: p.skin.slim });
    }
    const { name, solid, hidden, x, z, lift, turn, size: scale, pose } = p;
    return { name, skin: index, solid, hidden, pose, ...cleanGear(p), x, z, lift, turn, size: scale };
  });
  return {
    app: 'posecraft', type: 'scene', version: VERSION, skins, players: list, active, look: lookName,
    lights: Object.fromEntries(Object.keys(DEFAULT_LOOK).map(key => [key, lights[key]])),
    background: backgroundName, custom: [...BACKGROUNDS.custom.colors], photo: photo ? dataUrl(photo, 'image/jpeg') : null,
    blur: Number($('#blur').value), floor: $('#floor').checked, world: structuredClone(world), camera: currentCamera(), focus: focusPoint?.toArray() ?? null, size,
  };
}

const imageFrom = async url => createImageBitmap(await (await fetch(url)).blob());

/** Replaces everything with a cleaned scene. Every picture is decoded first, so a bad one changes nothing. */
async function applyScene(next) {
  const skins = await Promise.all(next.skins.map(async s => {
    const skin = await readSkin(await (await fetch(s.png)).blob());
    return { ...skin, slim: !skin.legacy && s.slim };
  }));
  const picture = next.photo ? await imageFrom(next.photo) : null;
  for (const p of next.players) {
    for (const item of Object.values(p.items)) {
      if (item?.type === 'custom') await addPicture(item.png, itemFits, 'That scene file is damaged.');
    }
    if (p.cape) await addPicture(p.cape.png, capeFits, 'That scene file is damaged.');
  }

  $('#msg').textContent = ''; // whatever it said was about the scene being replaced
  players.forEach(discard);
  players = next.players.map(p => newPlayer(nextId++, { ...p, skin: skins[p.skin], pose: structuredClone(p.pose) }));
  active = next.active;
  refresh();
  setActive(active);
  world = structuredClone(next.world);
  activeProp = 0;
  history.length = 0;
  committed = current();
  $('#undo').disabled = true;

  photo = picture ? scaled(picture, picture.width, picture.height) : null;
  // keep the file's own bytes: compressing again on every reload would wear the picture down
  if (photo) dataUrls.set(photo, next.photo);
  $('#blur').value = next.blur;
  $('#blur-out').textContent = `${next.blur}%`;
  BACKGROUNDS.custom.colors.splice(0, 2, ...next.custom);
  $('#bg-a').value = next.custom[0];
  $('#bg-b').value = next.custom[1];
  document.querySelector('[data-bg=custom] .chip').style.background = gradient(next.custom);

  lookName = Object.hasOwn(LIGHTS, next.look) ? next.look : null;
  lights = { ...next.lights };
  pressed('[data-light]', b => b.dataset.light === lookName);
  showGroup(LIGHTS[lookName]?.group ?? GROUPS[0]);
  showLights();
  setBackground(next.background);

  $('#floor').checked = next.floor;
  refresh();
  showWorld();
  size = next.size;
  pressed('[data-size]', b => Number(b.dataset.size) === size);
  focusPoint = next.focus ? new THREE.Vector3().fromArray(next.focus) : null;
  useCamera(next.camera);
  coverBackground();
  blurPhoto();
}

async function autosave() {
  if (!ready || busy || drag) return;
  const scene = capture();
  const string = JSON.stringify(scene);
  if (string === lastSaved) return;
  try {
    await writeScene('auto', scene);
    lastSaved = string;
  } catch (e) {
    console.warn(e);
    $('#file-msg').textContent = 'This browser is not keeping your scene. Save a scene file before you leave.';
  }
}

function scheduleSave() {
  if (!ready) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autosave, 800);
}
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autosave(); });

// keeps the scene about to be replaced, so it can be brought back
async function replaceScene(next, message) {
  const before = capture();
  await applyScene(next);
  try {
    await writeScene('previous', before);
    $('#restore-scene').disabled = false;
    $('#file-msg').textContent = message;
  } catch {
    $('#file-msg').textContent = `${message} The scene before it could not be kept.`;
  }
  scheduleSave();
}

const saveFile = (data, name) => {
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), name);
  $('#file-msg').textContent = `Saved ${name} to your downloads.`;
};

// wraps a file handler: reads the chosen file and reports anything wrong with it
function onFile(input, handle) {
  $(input).onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_FILE) throw new Error('That file is too big to be a Posecraft file.');
      await handle(parse(await file.text()));
    } catch (error) {
      console.warn(error);
      $('#file-msg').textContent = error.message;
    }
  };
}

$('#save-scene').onclick = () => saveFile(capture(), 'posecraft-scene.json');
$('#open-scene').onclick = () => $('#scene-file').click();
onFile('#scene-file', data => replaceScene(cleanScene(data), 'Scene opened.'));

// ---- templates ----
async function useTemplate(name) {
  const t = TEMPLATES[name];
  const sample = { png: dataUrl(sample0.canvas, 'image/png'), slim: sample0.slim };
  try {
    await replaceScene(cleanScene(templateScene(name, capture(), sample)), `${t.label} applied.`);
  } catch (error) {
    console.warn(error);
    $('#template-msg').textContent = 'That template could not be applied.';
    return;
  }
  // framed after the scene is in place, so it fits whoever is in it
  frameShot(t.shot, { azimuth: t.azimuth, elevation: t.elevation });
  if (t.pan) {
    const width = 2 * camera.position.distanceTo(orbit.target) * halfTan() * camera.aspect;
    const across = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).multiplyScalar(width * t.pan);
    camera.position.add(across);
    orbit.target.add(across);
    orbit.update();
    render();
  }
  $('#template-msg').textContent = `${t.label} applied. Restore previous, in the menu, brings your scene back.`;
  $('#file-msg').textContent = '';
}
choices('#templates', Object.entries(TEMPLATES).map(([key, t]) => [key, t.label]), 'template', name => {
  $('#template-menu').hidePopover();
  useTemplate(name);
});
for (const b of document.querySelectorAll('[data-template]')) {
  const picture = thumb(`template-${b.dataset.template}`);
  if (picture) b.prepend(picture);
}

let blank; // the scene the app starts with
$('#new-scene').onclick = () => replaceScene(blank, 'Started a new scene. Restore previous, in the menu, brings the old one back.');
$('#restore-scene').onclick = async () => {
  try {
    await replaceScene(cleanScene(await readScene('previous')), 'Brought the previous scene back.');
  } catch (error) {
    console.warn(error);
    $('#file-msg').textContent = 'The previous scene could not be read.';
  }
};

$('#export-backup').onclick = () => saveFile(backup(savedPoses.get(), savedCameras.get()), 'posecraft-backup.json');
$('#import-backup').onclick = () => $('#backup-file').click();

function askAbout(names) {
  const dialog = $('#clash');
  $('#clash-names').textContent = names.join(', ');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
}

onFile('#backup-file', async data => {
  const incoming = cleanBackup(data);
  const parts = [[savedPoses, incoming.poses], [savedCameras, incoming.cameras]];
  const names = parts.flatMap(([list, items]) => conflicts(list.get(), items));
  const mode = names.length ? await askAbout(names) : 'skip';
  if (!mode) {
    $('#file-msg').textContent = 'Import cancelled. Nothing changed.';
    return;
  }
  const total = { added: 0, replaced: 0, skipped: 0 };
  for (const [list, items] of parts) {
    const result = merge(list.get(), items, mode);
    if (!list.set(result.list)) throw new Error('This browser would not store the import. Private windows often block it.');
    for (const key in total) total[key] += result[key];
  }
  $('#file-msg').textContent = `Imported: ${total.added} added, ${total.replaced} replaced, ${total.skipped} skipped.`;
});

async function restoreAutosave() {
  blank = capture();
  try {
    const stored = await readScene('auto');
    $('#restore-scene').disabled = !(await readScene('previous'));
    if (stored) {
      try {
        await applyScene(cleanScene(stored));
      } catch (error) {
        console.warn(error);
        await writeScene('broken', stored); // set aside, never silently overwritten
        $('#file-msg').textContent = 'Your last scene could not be restored, so this is a new one.';
      }
    }
  } catch (e) {
    console.warn(e);
    $('#file-msg').textContent = 'This browser is not keeping your scene. Save a scene file before you leave.';
  }
  ready = true;
}

// ---- offline support ----
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(e => console.warn(e));

// ---- skin loading ----
async function load(file) {
  if (!file) return;
  try {
    setSkin(await readSkin(file), file.name.replace(/\.png$/i, ''));
    $('#msg').textContent = `Loaded ${file.name}.`;
  } catch (e) {
    $('#msg').textContent = e.message;
  }
}
$('#file').onchange = e => { load(e.target.files[0]); e.target.value = ''; };
$('.drop').onclick = () => $('#file').click();
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault();
  if (busy) return;
  $('[data-show=characters]').click();
  showSub('skin');
  load(e.dataTransfer.files[0]);
});
for (const b of document.querySelectorAll('[data-arm]')) b.onclick = () => setSkin({ ...me().skin, slim: b.dataset.arm === 'slim' });

camera.fov = lensFov(50);
camera.updateProjectionMatrix();
players = [newPlayer(nextId++, { skin: sample0, pose: structuredClone(PRESETS.Wave) })];
refresh();
setBackground('golden');
setLightPreset('golden');
setActive(0);
committed = current();
setShape('16:9');
fullBody();
setTool(false, false);
restoreAutosave();
$('#undo').disabled = true;
