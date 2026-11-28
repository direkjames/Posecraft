import * as THREE from 'three';
import { particlePlaces } from './world.js';

// one block is 16 skin pixels, so a player is just under two blocks tall
const B = 16;
const GROUND_TEXTURE = { stone: 'stone', sand: 'sand', planks: 'oak_planks', snow: 'snow', netherrack: 'netherrack' };
// pale blocks burn out under bright lights, so they are toned down
const GROUND_TINT = { sand: '#b9b9b9', snow: '#a2a9b2' };

const canvasTexture = canvas => {
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};

// a small square of pixels from a texture, as its own canvas
function crop(source, x, y, width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

/** Draws the ground, props and particles into the scene. */
export function createWorldView(scene) {
  let art = null;
  const textures = new Map(), materials = new Map();
  const material = (name, extra) => {
    const key = name + JSON.stringify(extra ?? '');
    if (!materials.has(key)) {
      if (!textures.has(name)) textures.set(name, canvasTexture(art[name]));
      materials.set(key, new THREE.MeshStandardMaterial({ map: textures.get(name), roughness: 0.85, ...extra }));
    }
    return materials.get(key);
  };

  /** A box measured in skin pixels whose pictures repeat once per block. names = one, or [side, top, bottom]. */
  function box(parent, w, h, d, x, y, z, names) {
    const [side, top = side, bottom = top] = [].concat(names);
    const geometry = new THREE.BoxGeometry(w, h, d);
    const uv = geometry.attributes.uv;
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    faces.forEach(([fw, fh], face) => {
      for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, uv.getX(i) * (fw / B), uv.getY(i) * (fh / B));
    });
    const extra = name => (name === 'oak_leaves' ? { alphaTest: 0.5, color: '#91bd59', side: THREE.DoubleSide } : undefined);
    const mesh = new THREE.Mesh(geometry, [side, side, top, bottom, side, side].map(n => material(n, extra(n))));
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const BUILD = {
    platform: g => box(g, B * 3, B / 2, B * 3, 0, 0, 0, 'cobblestone'),
    steps: g => [0, 1, 2].forEach(i => box(g, B * 2, (B / 2) * (i + 1), B / 2, 0, 0, B / 2 - (i * B) / 2, 'stone')),
    rock: g => [[0, 0, 0, 14], [11, 0, 3, 9], [-9, 0, 6, 7], [2, 12, -1, 8]].forEach(([x, y, z, s]) => {
      box(g, s, s, s, x, y, z, 'cobblestone').rotation.y = (x + z) * 0.11;
    }),
    tree(g) {
      box(g, B, B * 4, B, 0, 0, 0, ['oak_log', 'oak_log_top']);
      box(g, B * 5, B * 2, B * 5, 0, B * 3, 0, 'oak_leaves');
      box(g, B * 3, B, B * 3, 0, B * 5, 0, 'oak_leaves');
    },
    fence(g) {
      for (const x of [-B, 0, B]) box(g, 4, 22, 4, x, 0, 0, 'oak_planks');
      for (const y of [8, 17]) box(g, B * 2, 3, 2, 0, y, 0, 'oak_planks');
    },
    campfire(g) {
      for (const [y, turn] of [[0, 0], [3, Math.PI / 2]]) {
        const layer = new THREE.Group();
        layer.rotation.y = turn;
        g.add(layer);
        for (const z of [-5, 5]) box(layer, B, 4, 4, 0, y, z, 'campfire_log');
      }
      const flame = material('campfire_fire', { alphaTest: 0.4, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: textures.get('campfire_fire') ?? null });
      flame.emissiveMap = flame.map;
      for (const turn of [Math.PI / 4, -Math.PI / 4]) {
        const fire = new THREE.Mesh(new THREE.PlaneGeometry(B, B), flame);
        fire.position.y = 3 + B / 2;
        fire.rotation.y = turn;
        g.add(fire);
      }
    },
    chest(g) {
      // the chest picture is laid out like a skin box: [left, top] of each face, drawn upside down
      const sheet = art.normal;
      const part = (w, h, d, u, v, y, z) => {
        const faces = [[u, v + d, d, h], [u + d + w, v + d, d, h], [u + d, v, w, d], [u + d + w, v, w, d], [u + d + w + d, v + d, w, h], [u + d, v + d, w, h]];
        const mats = faces.map(([x, top, fw, fh], i) => {
          const picture = crop(sheet, x, top, fw, fh);
          const map = canvasTexture(picture);
          if (i !== 2 && i !== 3) {
            map.center.set(0.5, 0.5);
            map.rotation = Math.PI;
          }
          return new THREE.MeshStandardMaterial({ map, roughness: 0.7 });
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
        mesh.position.set(0, y + h / 2, z);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.ownMaterials = true;
        g.add(mesh);
      };
      part(14, 10, 14, 0, 19, 0, 0);
      part(14, 5, 14, 0, 0, 9, 0);
      part(2, 4, 1, 0, 0, 7, 7.5);
    },
  };

  const root = new THREE.Group();
  scene.add(root);
  const propRoot = new THREE.Group(), particleRoot = new THREE.Group();
  root.add(propRoot, particleRoot);

  const empty = group => {
    group.traverse(o => {
      o.geometry?.dispose();
      if (o.userData.ownMaterials) for (const m of o.material) { m.map.dispose(); m.dispose(); }
      if (o.isSprite) o.material.dispose();
    });
    group.clear();
  };

  // ---- ground: fades out far away, so it meets any background without a hard horizon ----
  let ground = null, groundName = 'none';
  function setGround(name) {
    if (name === groundName && (ground || name === 'none')) return;
    if (ground) {
      root.remove(ground);
      ground.geometry.dispose();
      ground.material.map.dispose();
      ground.material.alphaMap.dispose();
      ground.material.dispose();
      ground = null;
    }
    groundName = name;
    if (name === 'none' || !art) return;
    const picture = name === 'grass' ? crop(art.block, 16, 0, 16, 16) : art[GROUND_TEXTURE[name]];
    const size = B * 40;
    const map = canvasTexture(picture);
    map.repeat.set(size / B, size / B);
    const fade = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    const f = fade.getContext('2d');
    const round = f.createRadialGradient(128, 128, 40, 128, 128, 128);
    round.addColorStop(0, '#fff');
    round.addColorStop(1, '#000');
    f.fillStyle = round;
    f.fillRect(0, 0, 256, 256);
    ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({
      map, alphaMap: new THREE.CanvasTexture(fade), transparent: true, roughness: 0.95,
      color: GROUND_TINT[name] ?? '#ffffff',
    }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    root.add(ground);
  }

  // ---- props ----
  let builtProps = '';
  function setProps(list) {
    const types = list.map(p => p.type).join();
    if (types !== builtProps && art) {
      empty(propRoot);
      for (const [i, p] of list.entries()) {
        const g = new THREE.Group();
        BUILD[p.type](g);
        g.traverse(o => { if (o.isMesh) o.userData.prop = i; });
        propRoot.add(g);
      }
      builtProps = types;
    }
    propRoot.children.forEach((g, i) => {
      const p = list[i];
      g.position.set(p.x, p.y, p.z);
      g.rotation.y = THREE.MathUtils.degToRad(p.turn);
      g.scale.setScalar(p.size / 100);
    });
  }

  // ---- particles: little pictures that always face the camera ----
  const sprites = {};
  function spriteTexture(type) {
    if (sprites[type]) return sprites[type];
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const g = canvas.getContext('2d');
    const soft = (color, radius) => {
      const fill = g.createRadialGradient(32, 32, 0, 32, 32, radius);
      fill.addColorStop(0, color);
      fill.addColorStop(1, `${color.slice(0, 7)}00`);
      g.fillStyle = fill;
      g.fillRect(0, 0, 64, 64);
    };
    const pixels = (rows, color) => {
      g.fillStyle = color;
      const cell = 64 / rows.length;
      rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') g.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5); }));
    };
    if (type === 'sparks') { soft('#ffd24a88', 32); pixels(['........', '...#....', '...#....', '.#####..', '...#....', '...#....', '........', '........'], '#fff6c0'); }
    if (type === 'embers') { soft('#ff6a1a99', 32); g.fillStyle = '#ffd08a'; g.fillRect(24, 24, 16, 16); }
    if (type === 'snow') { g.fillStyle = '#ffffff'; g.fillRect(18, 18, 28, 28); soft('#ffffff55', 32); }
    if (type === 'hearts') pixels(['........', '.##..##.', '########', '########', '.######.', '..####..', '...##...', '........'], '#ff4a6e');
    if (type === 'magic') { soft('#b46aff99', 32); pixels(['...#....', '...#....', '..###...', '#######.', '..###...', '...#....', '...#....', '........'], '#e8d4ff'); }
    if (type === 'smoke') soft('#9a9aa0aa', 30);
    sprites[type] = new THREE.CanvasTexture(canvas);
    sprites[type].colorSpace = THREE.SRGBColorSpace;
    return sprites[type];
  }

  const SIZES = { sparks: 3, embers: 2.2, snow: 1.4, hearts: 3.2, magic: 3.4, smoke: 8 };
  let builtParticles = '';
  function setParticles(settings, area) {
    const key = JSON.stringify([settings, area]);
    if (key === builtParticles) return;
    builtParticles = key;
    empty(particleRoot);
    const { type, size } = settings;
    if (type === 'none') return;
    const glowing = ['sparks', 'embers', 'magic'].includes(type);
    for (const place of particlePlaces(settings, area)) {
      const material = new THREE.SpriteMaterial({
        map: spriteTexture(type), depthWrite: false, rotation: type === 'hearts' ? (place.shade - 0.5) * 0.7 : place.spin,
        blending: glowing ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: type === 'smoke' ? 0.5 : 0.6 + place.shade * 0.4,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.set(place.x, place.y, place.z);
      sprite.scale.setScalar((SIZES[type] * place.scale * size) / 100);
      particleRoot.add(sprite);
    }
  }

  return {
    setArt(textures_) { art = textures_; builtProps = ''; groundName = ''; },
    /** Matches the 3D objects to the world data; area = where the cast is. */
    sync(world, area) {
      setGround(world.ground);
      setProps(world.props);
      setParticles(world.particles, area);
    },
    propMeshes() {
      const out = [];
      propRoot.traverse(o => { if (o.isMesh) out.push(o); });
      return out;
    },
    get hasGround() { return !!ground; },
  };
}
