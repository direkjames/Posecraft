// Loads the textures copied from your own jar. src/mc/ is not in git, so it may be empty.
const files = import.meta.glob('./mc/*.png', { eager: true, query: '?url', import: 'default' });

const GRASS = [0x91, 0xbd, 0x59]; // plains grass color; the game tints its gray textures with it

const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

async function load(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = canvasOf(image.width, image.height);
  canvas.getContext('2d').drawImage(image, 0, 0);
  return canvas;
}

function tinted(source) {
  const canvas = canvasOf(source.width, source.height);
  const g = canvas.getContext('2d');
  g.drawImage(source, 0, 0);
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    for (let k = 0; k < 3; k++) pixels.data[i + k] = (pixels.data[i + k] * GRASS[k]) / 255;
  }
  g.putImageData(pixels, 0, 0);
  return canvas;
}

/** { name: canvas } for every texture, plus block (side, top, dirt in one strip). null if they are missing. */
export async function loadTextures() {
  const found = Object.fromEntries(await Promise.all(Object.entries(files).map(
    async ([path, url]) => [path.replace(/^.*\/|\.png$/g, ''), await load(url)],
  )));
  if (!found.diamond_sword || !found.dirt) return null;
  const strip = canvasOf(48, 16);
  const g = strip.getContext('2d');
  g.drawImage(found.grass_block_side, 0, 0);
  g.drawImage(tinted(found.grass_block_side_overlay), 0, 0);
  g.drawImage(tinted(found.grass_block_top), 16, 0, 16, 16);
  g.drawImage(found.dirt, 32, 0);
  if (found.campfire_fire) {
    // an animation strip: the first frame is enough for a still picture
    const frame = canvasOf(16, 16);
    frame.getContext('2d').drawImage(found.campfire_fire, 0, 0);
    found.campfire_fire = frame;
  }
  return { ...found, block: strip };
}
