import * as THREE from 'three';
import { ORIGINS, boxData, jointData, jointPositions, miter, positions, trimmed, voxelize } from './geometry.js';

import { ITEMS, TORCH_FLAME, TORCH_STICK, BLOCK_FACES, extrude, box } from './props.js';

const rad = THREE.MathUtils.degToRad;

const BEVEL = 0.2;

// Bends the shading normal near box edges, so edges catch light like a bevel without extra geometry.
function bevel(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 boxPos;\nattribute vec3 boxHalf;\nvarying vec3 vBoxPos;\nvarying vec3 vBoxHalf;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoxPos = boxPos;\nvBoxHalf = boxHalf;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform mat3 normalMatrix;\nvarying vec3 vBoxPos;\nvarying vec3 vBoxHalf;')
    .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      vec3 edge = vBoxPos - clamp(vBoxPos, -(vBoxHalf - ${BEVEL}), vBoxHalf - ${BEVEL});
      if (dot(edge, edge) > 1e-6) normal = normalize(normalMatrix * normalize(edge));`);
}

/** Builds the posable character. Returns { root, meshes, apply(pose), dispose() }. */
export function buildRig(texture, { slim, legacy, hat, canvas }, { solid = true } = {}) {
  const texHeight = legacy ? 32 : 64;
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  const opaque = (u, v) => pixels[(Math.floor(v * canvas.height) * canvas.width + Math.floor(u * canvas.width)) * 4 + 3] > 127;
  const materials = [], meshes = [], bends = {};

  const material = outer => {
    const m = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, alphaTest: outer ? 0.5 : 0, roughness: 0.55, metalness: 0 });
    if (!outer) m.onBeforeCompile = bevel;
    materials.push(m);
    return m;
  };
  const group = (parent, x, y, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  // box = { half, center } describes the whole part in this mesh's frame, for the bevel
  const mesh = (parent, data, joint, outer, nearY, farY, box) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions(data.verts, nearY, farY), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
    // unbevelled meshes get a huge box, so they never reach an edge
    const half = box?.half ?? [1e3, 1e3, 1e3];
    const straight = positions(data.verts, nearY, farY);
    geo.setAttribute('boxPos', new THREE.BufferAttribute(straight.map((v, i) => (i % 3 === 1 ? v - (box?.center ?? 0) : v)), 3));
    geo.setAttribute('boxHalf', new THREE.Float32BufferAttribute(data.verts.flatMap(() => half), 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, material(outer));
    m.castShadow = m.receiveShadow = true;
    m.userData = { joint, verts: data.verts, farY };
    m.layers.enable(1);
    parent.add(m);
    meshes.push(m);
    return m;
  };

  // Which layers a part has, and where its pixels are. Old 64x32 skins mirror the right limbs.
  const layers = part => {
    const mirror = legacy && (part === 'lArm' || part === 'lLeg');
    const source = mirror ? part.replace('l', 'r') : part;
    const [base, over] = ORIGINS[source];
    const list = [{ origin: base, inflate: 0, mirror, outer: false }];
    const showOuter = legacy ? part === 'head' && hat : true;
    if (showOuter) list.push({ origin: over, inflate: part === 'head' ? 0.5 : 0.25, mirror, outer: true });
    return list;
  };

  /**
   * A 12-tall part split at its middle. `fixed` and `moving` are groups whose origin is the joint;
   * movingUp says whether the moving half is above the joint (torso) or below it (limbs).
   */
  const jointed = (bendId, part, w, fixed, moving, movingUp, fixedJoint) => {
    const halves = [], fillers = [];
    const fixedDir = movingUp ? -1 : 1;
    for (const l of layers(part)) {
      for (const isMoving of [false, true]) {
        const up = isMoving === movingUp;
        const data = boxData({
          ...l, w, h: 12, d: 4, texHeight, up,
          rows: up ? [0, 6] : [6, 12],
          caps: [up ? 'top' : 'bottom'],
        });
        const farY = (up ? 1 : -1) * (6 + l.inflate);
        const shape = l.outer && solid ? voxelize(data, l.inflate, 6 + l.inflate, opaque, Math.sign(farY)) : data;
        if (!shape.verts.length) continue;
        halves.push({
          isMoving,
          // the joint is the middle of the whole part, so it never gets a bevel
          mesh: mesh(isMoving ? moving : fixed, shape, isMoving ? bendId : fixedJoint, l.outer && !solid, () => 0, farY,
            l.outer ? undefined : { half: [w / 2, 6, 2], center: 0 }),
        });
      }
      // rounded outside of the joint; bend() gives it its real shape
      const data = jointData({ ...l, w, d: 4, texHeight, rows: movingUp ? [6, 5] : [5, 6] });
      const filler = mesh(fixed, { verts: data.verts.map(v => ({ ...v, k: 0 })), uvs: data.uvs }, bendId, l.outer, () => 0, 0);
      filler.userData.verts = data.verts;
      fillers.push(filler);
    }
    bends[bendId] = { moving, halves, fillers, fixedDir };
  };

  const root = new THREE.Group();
  const hands = {};
  const body = group(root, 0, 12);
  const waist = group(body, 0, 6);
  const hips = group(body, 0, 6);
  jointed('waist', 'body', 8, hips, waist, true, 'body');

  const head = group(waist, 0, 6);
  for (const l of layers('head')) {
    const data = boxData({ ...l, w: 8, h: 8, d: 8, texHeight, up: true, caps: ['top', 'bottom'] });
    const shape = l.outer && solid ? voxelize(data, l.inflate, 8 + 2 * l.inflate, opaque) : data;
    if (shape.verts.length) {
      mesh(head, shape, 'head', l.outer && !solid, () => -l.inflate, 8 + l.inflate,
        l.outer ? undefined : { half: [4, 4, 4], center: 4 });
    }
  }

  const armW = slim ? 3 : 4;
  const shoulders = {};
  const hipsOf = {};
  for (const [side, s] of [['r', -1], ['l', 1]]) {
    const shoulder = group(waist, s * 5, 4);
    const x = s * (armW / 2 - 1);
    const upper = group(shoulder, x, -4);
    const fore = group(shoulder, x, -4);
    jointed(side + 'Elbow', side + 'Arm', armW, upper, fore, false, side + 'Arm');
    hands[side] = group(fore, 0, -5);
    shoulders[side] = shoulder;

    const hip = group(body, s * 2, 0);
    const thigh = group(hip, 0, -6);
    const shin = group(hip, 0, -6);
    jointed(side + 'Knee', side + 'Leg', 4, thigh, shin, false, side + 'Leg');
    hipsOf[side] = hip;
  }

  function bend(id, bendRad, leanRad = 0) {
    const { moving, halves, fillers, fixedDir } = bends[id];
    const angle = Math.hypot(bendRad, leanRad);
    if (angle < 1e-6) moving.quaternion.identity();
    else moving.quaternion.setFromAxisAngle(new THREE.Vector3(bendRad / angle, 0, leanRad / angle), angle);
    const update = (m, fill) => {
      const attr = m.geometry.attributes.position;
      fill(attr.array);
      attr.needsUpdate = true;
      m.geometry.computeVertexNormals();
      m.geometry.computeBoundingSphere();
    };
    for (const { isMoving, mesh: m } of halves) {
      const sign = isMoving ? -1 : 1;
      update(m, out => trimmed(m.userData.verts, (x, z) => sign * miter(x, z, bendRad, leanRad), m.userData.farY, out));
    }
    for (const m of fillers) update(m, out => jointPositions(m.userData.verts, bendRad, leanRad, fixedDir, out));
  }

  function apply(p) {
    body.rotation.set(rad(p.body.lean), rad(p.body.turn), rad(p.body.tilt), 'YXZ');
    head.rotation.set(rad(p.head.nod), rad(p.head.turn), rad(p.head.tilt), 'YXZ');
    // lean is a rotation about Z, where positive moves the top toward -x
    bend('waist', rad(p.waist.bend), rad(-p.waist.side));
    for (const [side, s] of [['r', -1], ['l', 1]]) {
      const a = p[side + 'Arm'], l = p[side + 'Leg'];
      shoulders[side].rotation.set(rad(-a.forward), rad(s * a.twist), rad(s * a.out), 'ZXY');
      hipsOf[side].rotation.set(rad(-l.forward), rad(s * l.twist), rad(s * l.out), 'ZXY');
      bend(side + 'Elbow', rad(-p[side + 'Elbow'].bend));
      bend(side + 'Knee', rad(p[side + 'Knee'].bend));
    }
    // keep the lowest point on the floor
    // measured without the parent, which only moves, turns and resizes the whole player
    const parent = root.parent;
    root.parent = null;
    root.position.y = 0;
    root.updateMatrixWorld(true);
    const floor = new THREE.Box3();
    for (const m of meshes) if (!m.userData.prop) floor.expandByObject(m, true);
    root.position.y = -floor.min.y;
    placeShield();
    root.parent = parent;
  }

  // ---- things added on top of the body; replaced whenever they change ----
  const extras = new Map(); // slot -> { holder, parts, dispose }

  function clear(slot) {
    const old = extras.get(slot);
    if (!old) return;
    old.holder.removeFromParent();
    for (const part of old.parts) {
      meshes.splice(meshes.indexOf(part), 1);
      part.geometry.dispose();
      part.material.dispose();
    }
    old.textures.forEach(t => t.dispose());
    extras.delete(slot);
  }

  const prop = (holder, geometry, material, joint) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    m.userData = { joint, prop: true };
    m.layers.enable(1);
    holder.add(m);
    meshes.push(m);
    return m;
  };

  // a texture made for this item, thrown away with it
  const textureOf = image => {
    const map = new THREE.CanvasTexture(image);
    map.flipY = false;
    map.magFilter = map.minFilter = THREE.NearestFilter;
    map.generateMipmaps = false;
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  };

  const shape = (positions, attribute, values, size) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute(attribute, new THREE.Float32BufferAttribute(values, size));
    geometry.computeVertexNormals();
    return geometry;
  };

  // flat pictures (tools, bow, your own) become solid pixels, turned upright around the grip
  function flat(image, grip, unit) {
    const { width, height } = image;
    const data = image.getContext('2d').getImageData(0, 0, width, height).data;
    const colors = Array.from({ length: width * height }, (_, i) => (data[i * 4 + 3] > 127
      ? (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2] : null));
    const solidPixels = extrude({ width, height, colors }, grip);
    const tint = new THREE.Color();
    const geometry = shape(solidPixels.positions, 'color', solidPixels.colors.flatMap(c => tint.setHex(c).toArray()), 3);
    geometry.rotateZ(rad(45));
    geometry.scale(unit, unit, unit);
    return geometry;
  }

  let shield = null; // kept upright by apply()

  /** item = { type, turn, slide, size }; art = textures from your jar, or the canvas of your own picture. */
  function setItem(side, item, art) {
    clear(side);
    if (shield?.side === side) shield = null;
    if (!item || !art) return;
    const s = side === 'r' ? -1 : 1;
    const holder = new THREE.Group(); // at the fist
    const aim = new THREE.Group(); // the player's angle adjustment
    const model = new THREE.Group();
    holder.add(aim);
    aim.add(model);
    model.scale.setScalar(item.size / 100);
    const parts = [], textures = [];
    const add = (geometry, material) => {
      const m = prop(model, geometry, material, side + 'Elbow');
      parts.push(m);
      return m;
    };
    const solid = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
    const mapped = (map, extra) => new THREE.MeshStandardMaterial({ map, roughness: 0.6, side: THREE.DoubleSide, alphaTest: 0.5, ...extra });
    // upright art laid across the fist, pointing the way the fist faces, tipped up by `tilt` degrees
    const held = tilt => {
      aim.rotation.x = rad(-(tilt + item.turn));
      model.rotation.set(rad(90), rad(90), 0);
      model.position.z = item.slide / 2;
    };

    const known = ITEMS[item.type];
    if (known?.texture) {
      add(flat(art[known.texture], known.grip, 0.85), solid());
      held(item.type === 'bow' ? 0 : 12);
    } else if (item.type === 'custom') {
      add(flat(art, [art.width * 0.22, art.height * 0.78], 13.6 / Math.max(art.width, art.height)), solid());
      held(12);
    } else if (item.type === 'torch') {
      const map = textureOf(art.torch);
      textures.push(map);
      const stick = box(2, 8, 2, TORCH_STICK), flame = box(2, 2, 2, TORCH_FLAME);
      add(shape(stick.positions, 'uv', stick.uvs, 2), mapped(map)).position.y = 1;
      add(shape(flame.positions, 'uv', flame.uvs, 2), mapped(map, { emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.9 })).position.y = 6;
      // gripped near the bottom, standing up out of the fist
      aim.rotation.x = rad(-(30 + item.turn));
      model.rotation.x = rad(90);
      model.position.z = item.slide / 2;
    } else if (item.type === 'block') {
      const map = textureOf(art.block);
      textures.push(map);
      const cube = box(6, 6, 6, BLOCK_FACES);
      add(shape(cube.positions, 'uv', cube.uvs, 2), mapped(map));
      // resting on top of the fist
      model.rotation.x = rad(90);
      model.position.set(0, item.slide / 2, 2 + (3 * item.size) / 100);
      aim.rotation.z = rad(item.turn);
    } else if (item.type === 'shield') {
      const map = textureOf(art.shield_base_nopattern);
      textures.push(map);
      const data = boxData({ w: 12, h: 22, d: 1, origin: [0, 0], up: true, caps: ['top', 'bottom'] });
      const geometry = shape(positions(data.verts, () => -11, 11), 'uv', data.uvs, 2);
      add(geometry, mapped(map));
      model.scale.multiplyScalar(0.7);
    }
    if (item.type === 'shield') {
      // strapped to the outside of the forearm; apply() keeps it standing upright
      root.add(holder);
      shield = { side, s, holder, model, aim, item };
    } else {
      hands[side].add(holder);
    }
    extras.set(side, { holder, parts, textures });
  }

  function placeShield() {
    if (!shield) return;
    const { side, s, holder, model, item } = shield;
    root.updateMatrixWorld(true);
    const hand = hands[side];
    const turn = hand.getWorldQuaternion(new THREE.Quaternion());
    const away = new THREE.Vector3(s, 0, 0).applyQuaternion(turn);
    away.y = 0;
    if (away.lengthSq() < 0.05) away.set(0, 0, 1);
    away.normalize();
    const middle = hand.localToWorld(new THREE.Vector3(0, 2 + item.slide / 2, 0));
    holder.position.copy(root.worldToLocal(middle.addScaledVector(away, armW / 2 + 0.9)));
    const rootTurn = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    holder.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(away.x, away.z)).premultiply(rootTurn);
    model.rotation.z = rad(item.turn);
  }

  /** cape = { mode: 'cape' | 'elytra', lift, spread } with its picture on a 64x32 canvas. */
  function setCape(cape, image) {
    clear('cape');
    if (!cape || !image) return;
    const map = new THREE.CanvasTexture(image);
    map.flipY = false;
    map.magFilter = map.minFilter = THREE.NearestFilter;
    map.generateMipmaps = false;
    map.colorSpace = THREE.SRGBColorSpace;
    const holder = new THREE.Group();
    holder.position.set(0, 6, -2.4);
    waist.add(holder);
    const parts = [];
    const sheet = (parent, box, mirror) => {
      const data = boxData({ ...box, up: true, caps: ['top', 'bottom'], mirror, texHeight: 32 });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions(data.verts, () => -box.h, 0), 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
      geometry.computeVertexNormals();
      const m = prop(parent, geometry, new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.7 }), 'waist');
      parts.push(m);
      return m;
    };
    if (cape.mode === 'elytra') {
      // old cape files have nothing in the wing area; the cape picture is used then
      const wingPixels = image.getContext('2d').getImageData(22, 0, 24, 22).data;
      const painted = wingPixels.some((v, i) => i % 4 === 3 && v > 127);
      const box = painted ? { w: 10, h: 20, d: 2, origin: [22, 0] } : { w: 10, h: 16, d: 1, origin: [0, 0] };
      for (const s of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(s * 4.5, 0, 0);
        hinge.rotation.set(rad(cape.lift), 0, rad(s * cape.spread), 'ZXY');
        holder.add(hinge);
        const wing = sheet(hinge, box, s > 0);
        wing.rotation.y = Math.PI; // the painted side faces backwards
        wing.scale.x = 0.58;
        wing.position.set(-s * 2.7, 0, -0.2 - (s > 0 ? 0.05 : 0));
      }
    } else {
      holder.rotation.x = rad(cape.lift);
      sheet(holder, { w: 10, h: 16, d: 1, origin: [0, 0] }, false).rotation.y = Math.PI;
    }
    extras.set('cape', { holder, parts, textures: [map] });
  }

  return {
    root, head, meshes, apply, setItem, setCape,
    dispose: () => {
      for (const slot of [...extras.keys()]) clear(slot);
      meshes.forEach(m => m.geometry.dispose());
      materials.forEach(m => m.dispose());
      texture.dispose();
    },
  };
}
