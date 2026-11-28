import * as THREE from 'three';

/** Reads and checks an uploaded skin. Throws an Error with a message for the player. */
export async function readSkin(file) {
  if (file.type !== 'image/png') throw new Error('That is not a PNG. Choose a Minecraft skin file ending in .png.');
  if (file.size > 1024 * 1024) throw new Error('That file is too big to be a Minecraft skin.');
  let image;
  try { image = await createImageBitmap(file); } catch { throw new Error('That PNG could not be opened. Try another file.'); }
  const { width, height } = image;
  if (width !== 64 || (height !== 64 && height !== 32)) {
    throw new Error(`Skins are 64×64 or 64×32 pixels. This one is ${width}×${height}.`);
  }
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').drawImage(image, 0, 0);
  return describe(canvas);
}

export function describe(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const legacy = canvas.height === 32;
  const alpha = (x, y, w, h) => ctx.getImageData(x, y, w, h).data.filter((_, i) => i % 4 === 3);
  return {
    canvas,
    legacy,
    // slim arms leave this column of the right arm empty
    slim: !legacy && alpha(54, 20, 1, 1)[0] === 0,
    // many old skins fill the unused hat area with solid color; showing it would hide the face
    hat: !legacy || alpha(32, 0, 32, 16).some(a => a < 255),
  };
}

export function skinTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** An original placeholder skin, so we ship no Mojang art. */
export function placeholderSkin() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const g = canvas.getContext('2d');
  const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const skin = '#d69670', hair = '#3a2634', hoodie = '#248480', trim = '#f0c85a', pants = '#303454', shoe = '#e8e8ec';
  // head
  fill(skin, 0, 8, 32, 8); fill(hair, 8, 0, 8, 8); fill(skin, 16, 0, 8, 8);
  fill(hair, 0, 8, 32, 2); fill(hair, 24, 8, 8, 8); fill(hair, 0, 10, 3, 3); fill(hair, 21, 10, 3, 3);
  fill(hair, 8, 10, 3, 1); fill(hair, 14, 10, 2, 1);
  fill('#fff', 9, 12, 1, 1); fill('#fff', 14, 12, 1, 1); fill('#284696', 10, 12, 1, 1); fill('#284696', 13, 12, 1, 1);
  fill('#965046', 11, 14, 2, 1);
  // torso
  fill(hoodie, 16, 16, 24, 16); fill(trim, 22, 20, 1, 4); fill(trim, 25, 20, 1, 4); fill(trim, 16, 31, 24, 1);
  // arms: right at (40,16), left at (32,48)
  for (const [x, y] of [[40, 16], [32, 48]]) {
    fill(hoodie, x, y, 16, 16); fill(trim, x, y + 12, 16, 1); fill(skin, x, y + 13, 16, 3); fill(skin, x + 8, y, 4, 4);
  }
  // legs: right at (0,16), left at (16,48)
  for (const [x, y] of [[0, 16], [16, 48]]) {
    fill(pants, x, y, 16, 16); fill(shoe, x, y + 14, 16, 2); fill(shoe, x + 8, y, 4, 4);
  }
  // outer layer: hair over the head, a hood edge and cuffs
  fill(hair, 40, 0, 8, 8); fill(hair, 32, 8, 32, 2); fill(hair, 56, 8, 8, 7);
  fill(hair, 32, 10, 4, 2); fill(hair, 52, 10, 4, 2); fill(hair, 40, 10, 2, 1); fill(hair, 45, 10, 3, 1); fill(hair, 47, 11, 1, 2);
  fill(hoodie, 16, 36, 24, 2); fill(hoodie, 20, 38, 2, 2); fill(hoodie, 26, 38, 2, 2); fill(hoodie, 32, 38, 8, 3);
  fill(trim, 40, 44, 16, 1); fill(trim, 48, 60, 16, 1);
  return describe(canvas);
}
