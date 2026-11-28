// Pure skin-box geometry (no three.js) so it can be tested in Node.

/** Texture origins [base, outer layer] for each part of a 64x64 skin. */
export const ORIGINS = {
  head: [[0, 0], [32, 0]],
  body: [[16, 16], [16, 32]],
  rArm: [[40, 16], [40, 32]],
  lArm: [[32, 48], [48, 48]],
  rLeg: [[0, 16], [0, 32]],
  lLeg: [[16, 48], [48, 48]],
};

/**
 * Height of the cut where the two halves of a joint meet, at (x, z), for a swing of bend (about X) and
 * lean (about Z), radians. The fixed half meets it at y = t, the moving half (in its own rotated frame)
 * at y = -t, which are the same points.
 */
export function miter(x, z, bend, lean = 0) {
  const angle = Math.hypot(bend, lean);
  if (angle < 1e-6) return 0;
  return ((lean * x - bend * z) / angle) * Math.tan(angle / 2);
}

/** The point (x, y, z) swung by the given fraction of the bend. */
export function swing([x, y, z], bend, lean, fraction = 1) {
  const angle = Math.hypot(bend, lean);
  if (angle < 1e-6) return [x, y, z];
  const ax = bend / angle, az = lean / angle, c = Math.cos(angle * fraction), s = Math.sin(angle * fraction);
  const along = (ax * x + az * z) * (1 - c);
  return [x * c - az * y * s + ax * along, y * c + (az * x - ax * z) * s, z * c + ax * y * s + az * along];
}

const SWEEP = 8;

/** The four side faces of a box: texture column and width, and the (x, z) at fraction f across it. */
function sideFaces({ w, d, inflate = 0, origin: [u0], mirror = false }) {
  const hx = w / 2 + inflate, hz = d / 2 + inflate;
  const right = [u0, d], front = [u0 + d, w], left = [u0 + d + w, d], back = [u0 + d + w + d, w];
  return [
    [front, f => [-hx + 2 * hx * f, hz]],
    [back, f => [hx - 2 * hx * f, -hz]],
    [mirror ? left : right, f => [-hx, -hz + 2 * hz * f]], // character's right is -x
    [mirror ? right : left, f => [hx, hz - 2 * hz * f]],
  ];
}

/**
 * The rounded filler on the outside of a joint: the cross-section swept from the fixed half to the moving
 * one. rows = [fixed, moving] texture rows next to the joint. Pair with jointPositions().
 */
export function jointData(box) {
  const { d, origin, rows, mirror = false, texHeight = 64 } = box;
  const verts = [], uvs = [];
  for (const [[u, width], xz] of sideFaces(box)) {
    for (let i = 0; i < width; i++) for (let j = 0; j < SWEEP; j++) {
      const tu = u + (mirror ? width - i - 0.5 : i + 0.5);
      const tv = origin[1] + d + rows[j < SWEEP / 2 ? 0 : 1] + 0.5;
      for (const [a, b] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) {
        const [x, z] = xz((i + a) / width);
        verts.push({ x, z, f: (j + b) / SWEEP });
        uvs.push(tu / 64, tv / texHeight);
      }
    }
  }
  return { verts, uvs };
}

/** Filler positions in the fixed half's frame. fixedDir is +1 if that half is above the joint. */
export function jointPositions(verts, bend, lean, fixedDir, out = new Float32Array(verts.length * 3)) {
  const angle = Math.hypot(bend, lean) || 1;
  const gx = lean / angle, gz = -bend / angle;
  verts.forEach(({ x, z, f }, i) => {
    // only the outside of the bend needs filling: pull inside points back onto the hinge line
    const p = gx * x + gz * z;
    const inside = fixedDir * p > 0 ? p : 0;
    out.set(swing([x - inside * gx, 0, z - inside * gz], bend, lean, f), i * 3);
  });
  return out;
}

/**
 * One box (or half of a jointed box). Y runs from `near` (the joint end) to `far`.
 * rows = [first, last] texture rows of the side faces covered by this piece.
 * Returns vertices as { x, z, k } with k = 0 at near and 1 at far, plus matching uvs.
 */
export function boxData({ w, h, d, inflate = 0, origin, rows = [0, h], up, caps, mirror = false, texHeight = 64 }) {
  const [u0, v0] = origin;
  const hx = w / 2 + inflate, hz = d / 2 + inflate;
  const verts = [], uvs = [];
  const quadGrid = (nu, nv, point, tex, flip) => {
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const c = [[i, j], [i, j + 1], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i + 1, j]];
      if (flip) c.reverse();
      for (const [a, b] of c) {
        verts.push(point(a / nu, b / nv));
        // each cell is one skin pixel: sample its centre so antialiased edges never pick up a neighbour
        const [u, v] = tex((i + 0.5) / nu, (j + 0.5) / nv);
        uvs.push(u / 64, v / texHeight);
      }
    }
  };
  // fv runs down the texture; a piece above its joint has its far end at the top.
  const k = fv => (up ? 1 - fv : fv);
  const nv = rows[1] - rows[0];
  const sideV = fv => v0 + d + rows[0] + fv * nv;
  const side = ([u, width], xz) => quadGrid(
    width, nv,
    (fu, fv) => { const [x, z] = xz(fu); return { x, z, k: k(fv) }; },
    (fu, fv) => [u + (mirror ? 1 - fu : fu) * width, sideV(fv)],
  );
  for (const [face, xz] of sideFaces({ w, d, inflate, origin, mirror })) side(face, xz);

  const cap = (u, kEnd, flip) => quadGrid(
    w, d,
    (fu, fv) => ({ x: -hx + 2 * hx * fu, z: -hz + 2 * hz * fv, k: kEnd }),
    (fu, fv) => [u + (mirror ? 1 - fu : fu) * w, v0 + fv * d],
    flip,
  );
  if (caps.includes('top')) cap(u0 + d, up ? 1 : 0, false);
  if (caps.includes('bottom')) cap(u0 + d + w, up ? 0 : 1, true);
  return { verts, uvs };
}

/** Flat xyz array for boxData output. nearY(x, z) gives the joint-end height. */
export function positions(verts, nearY, farY, out = new Float32Array(verts.length * 3)) {
  verts.forEach(({ x, z, k }, i) => {
    const near = nearY(x, z);
    out[i * 3] = x;
    out[i * 3 + 1] = near + (farY - near) * k;
    out[i * 3 + 2] = z;
  });
  return out;
}

/**
 * Positions for one half of a joint. Pixels stay where they are; only what crosses the cut (the inside
 * of the bend) is trimmed off, so nothing is ever stretched along the limb.
 */
export function trimmed(verts, cutY, farY, out = new Float32Array(verts.length * 3)) {
  const dir = Math.sign(farY), length = Math.abs(farY);
  verts.forEach(({ x, z, k }, i) => {
    out[i * 3] = x;
    out[i * 3 + 1] = dir * Math.max(k * length, dir * cutY(x, z));
    out[i * 3 + 2] = z;
  });
  return out;
}

/**
 * Turns a flat outer layer (boxData of the inflated box) into solid 3D pixels. Cells whose skin pixel is
 * see-through are dropped; the others reach inward by `depth` to the base box. `length` is the piece's
 * extent along y, so top and bottom caps can move inward too, and dir is the way y runs as k grows.
 * opaque(u, v) takes 0..1 texture coordinates.
 */
export function voxelize({ verts, uvs }, depth, length, opaque, dir = 1) {
  const out = { verts: [], uvs: [] };
  for (let c = 0; c < verts.length; c += 6) {
    const u = uvs[c * 2], v = uvs[c * 2 + 1];
    if (!opaque(u, v)) continue;
    const cell = verts.slice(c, c + 6);
    const same = key => cell.every(p => p[key] === cell[0][key]);
    let inward;
    const step = (p, by) => ({ ...p, k: p.k > 0.5 ? p.k - by / length : p.k + by / length });
    const cap = same('k');
    if (cap) inward = p => step(p, depth);
    else if (same('x')) inward = p => ({ ...p, x: p.x - Math.sign(p.x) * depth });
    else inward = p => ({ ...p, z: p.z - Math.sign(p.z) * depth });
    // every triangle must face away from its cube, or shadows treat it as inside and paint it black
    const at = p => [p.x, dir * p.k * length, p.z];
    const corners = [...cell, ...cell.map(inward)].map(at);
    const middle = [0, 1, 2].map(i => corners.reduce((sum, c) => sum + c[i], 0) / corners.length);
    const add = (...points) => {
      for (let t = 0; t < points.length; t += 3) {
        let [a, b, c] = points.slice(t, t + 3);
        const [pa, pb, pc] = [a, b, c].map(at);
        const e = pb.map((x, i) => x - pa[i]), f = pc.map((x, i) => x - pa[i]);
        const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
        if (n.reduce((sum, x, i) => sum + x * ((pa[i] + pb[i] + pc[i]) / 3 - middle[i]), 0) < 0) [b, c] = [c, b];
        for (const p of [a, b, c]) { out.verts.push(p); out.uvs.push(u, v); }
      }
    };
    // caps sit a hair lower than the sides they meet at the corners, so the two don't flicker
    const front = cap ? cell.map(p => step(p, 0.006)) : cell, back = cell.map(inward);
    add(...front, ...back);
    // the quad's four corners in order (its vertex order depends on which way it was wound)
    const flipped = cell[3].x !== cell[0].x || cell[3].z !== cell[0].z || cell[3].k !== cell[0].k;
    const loop = (flipped ? [0, 1, 4, 2] : [0, 1, 2, 5]);
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % 4];
      add(front[a], front[b], back[b], front[a], back[b], back[a]);
    });
  }
  return out;
}
