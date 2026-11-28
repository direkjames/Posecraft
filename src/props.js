// How each held item is built and gripped. The pictures come from src/mc/ (see tools/get-textures.mjs).
// No three.js here, so it can be tested.

// flat items are drawn diagonally, handle at the bottom left; grip = the pixel the fist closes around
export const ITEMS = {
  sword: { label: 'Diamond sword', texture: 'diamond_sword', grip: [3.5, 12.5] },
  pickaxe: { label: 'Diamond pickaxe', texture: 'diamond_pickaxe', grip: [4, 12] },
  axe: { label: 'Diamond axe', texture: 'diamond_axe', grip: [4, 12] },
  shovel: { label: 'Diamond shovel', texture: 'diamond_shovel', grip: [4.5, 12] },
  // held at the middle of the wood, string toward the archer
  bow: { label: 'Bow', texture: 'bow', grip: [4.5, 5.5] },
  shield: { label: 'Shield' },
  torch: { label: 'Torch' },
  block: { label: 'Grass block' },
};

const FACES = [ // outward normal, then that side's corners of a unit cube: bottom left, bottom right, top right, top left
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]],
  [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
  [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]],
  [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
  [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]],
  [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
];
const TRIANGLES = [0, 1, 2, 0, 2, 3];

/**
 * Turns flat pixels into solid 3D pixels, `depth` deep, with the grip pixel at the origin.
 * Faces between two filled pixels are left out. colors are any value; null means empty.
 */
export function extrude({ width, height, colors }, grip = [width / 2, height / 2], depth = 1) {
  const positions = [], out = [];
  const filled = (x, y) => x >= 0 && y >= 0 && x < width && y < height && colors[y * width + x] != null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!filled(x, y)) continue;
      for (const [[nx, ny, nz], corners] of FACES) {
        if (!nz && filled(x + nx, y - ny)) continue; // rows run downward
        for (const i of TRIANGLES) {
          const [cx, cy, cz] = corners[i];
          positions.push(x + cx - grip[0], grip[1] - y - 1 + cy, (cz - 0.5) * depth);
          out.push(colors[y * width + x]);
        }
      }
    }
  }
  return { positions, colors: out };
}

/**
 * A w x h x d box centred on the origin. rects gives each face's part of the texture as
 * [left, top, right, bottom] in 0..1, in the order front, back, right(+x), left, top, bottom.
 */
export function box(w, h, d, rects) {
  const positions = [], uvs = [];
  FACES.forEach(([, corners], face) => {
    const [left, top, right, bottom] = rects[face];
    const uv = [[left, bottom], [right, bottom], [right, top], [left, top]];
    for (const i of TRIANGLES) {
      const [x, y, z] = corners[i];
      positions.push((x - 0.5) * w, (y - 0.5) * h, (z - 0.5) * d);
      uvs.push(...uv[i]);
    }
  });
  return { positions, uvs };
}

// the placed torch: a 2x10 stick from the middle of its 16x16 texture, the top 2 pixels burning
const torch = (top, bottom, capTop, capBottom) => {
  const side = [7 / 16, top / 16, 9 / 16, bottom / 16];
  return [side, side, side, side, [7 / 16, capTop / 16, 9 / 16, (capTop + 2) / 16], [7 / 16, capBottom / 16, 9 / 16, (capBottom + 2) / 16]];
};
export const TORCH_FLAME = torch(6, 8, 6, 6);
export const TORCH_STICK = torch(8, 16, 8, 14);

// the grass block uses one strip of three pictures: side, top, dirt
const third = i => [i / 3, 0, (i + 1) / 3, 1];
export const BLOCK_FACES = [third(0), third(0), third(0), third(0), third(1), third(2)];
