import * as THREE from 'three';
import { ORIGINS, boxData, jointData, jointPositions, miter, positions, trimmed, voxelize } from './geometry.js';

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
    root.position.y = -new THREE.Box3().setFromObject(root, true).min.y;
    root.parent = parent;
  }

  return { root, head, meshes, apply, dispose: () => { meshes.forEach(m => m.geometry.dispose()); materials.forEach(m => m.dispose()); texture.dispose(); } };
}
