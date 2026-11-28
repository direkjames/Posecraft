// Scenery backgrounds, drawn by us on a canvas. The same seed gives the same picture every time.
import { seeded } from './world.js';

const SIZE = 1024;

const gradient = (g, stops) => {
  const fill = g.createLinearGradient(0, 0, 0, SIZE);
  stops.forEach(([at, color]) => fill.addColorStop(at, color));
  g.fillStyle = fill;
  g.fillRect(0, 0, SIZE, SIZE);
};

// blocky speckle, for rock and dust
const speckle = (g, random, cell, colors, share) => {
  for (let x = 0; x < SIZE; x += cell) {
    for (let y = 0; y < SIZE; y += cell) {
      if (random() > share) continue;
      g.fillStyle = colors[Math.floor(random() * colors.length)];
      g.fillRect(x, y, cell, cell);
    }
  }
};

const clouds = (g, random, color, count) => {
  g.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const x = random() * SIZE, y = 60 + random() * SIZE * 0.45;
    for (let part = 0; part < 4; part++) {
      g.fillRect(x + part * 38 - 40 + random() * 20, y + (part % 2) * 14, 70 + random() * 60, 26 + random() * 16);
    }
  }
};

const glow = (g, x, y, radius, color) => {
  const fill = g.createRadialGradient(x, y, 0, x, y, radius);
  fill.addColorStop(0, color);
  fill.addColorStop(1, `${color.slice(0, 7)}00`);
  g.fillStyle = fill;
  g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
};

const PAINTERS = {
  daysky(g, random) {
    gradient(g, [[0, '#5a9df0'], [0.75, '#bfe0ff'], [1, '#e8f6ff']]);
    clouds(g, random, '#ffffffd0', 11);
  },
  sunsetsky(g, random) {
    gradient(g, [[0, '#3b2c6e'], [0.45, '#c0507a'], [0.72, '#ff9a4d'], [1, '#ffd27a']]);
    glow(g, SIZE * 0.68, SIZE * 0.68, 280, '#fff0b0cc');
    g.fillStyle = '#fff6d0';
    g.fillRect(SIZE * 0.68 - 55, SIZE * 0.68 - 55, 110, 110);
    clouds(g, random, '#ffb08a80', 9);
  },
  starnight(g, random) {
    gradient(g, [[0, '#050a1f'], [0.7, '#142450'], [1, '#2a3f6e']]);
    for (let i = 0; i < 420; i++) {
      const size = random() < 0.92 ? 3 : 7;
      g.fillStyle = random() < 0.8 ? '#ffffff' : '#bcd4ff';
      g.globalAlpha = 0.35 + random() * 0.65;
      g.fillRect(random() * SIZE, random() * SIZE * 0.85, size, size);
    }
    g.globalAlpha = 1;
    glow(g, SIZE * 0.22, SIZE * 0.2, 190, '#cfe0ff66');
    g.fillStyle = '#eef3ff';
    g.fillRect(SIZE * 0.22 - 48, SIZE * 0.2 - 48, 96, 96);
    g.fillStyle = '#cfd8ee';
    g.fillRect(SIZE * 0.22 - 24, SIZE * 0.2 - 24, 24, 24);
    g.fillRect(SIZE * 0.22 + 8, SIZE * 0.2 + 12, 20, 20);
  },
  cave(g, random) {
    gradient(g, [[0, '#17181c'], [1, '#2a2c31']]);
    speckle(g, random, 32, ['#34363c', '#212227', '#404248', '#1a1b1f'], 0.85);
    for (let i = 0; i < 14; i++) {
      const x = random() * SIZE, y = random() * SIZE;
      const color = ['#4fe0d8', '#ffd24a', '#ff6a4a'][Math.floor(random() * 3)];
      glow(g, x, y, 60, `${color}55`);
      g.fillStyle = color;
      for (let k = 0; k < 5; k++) g.fillRect(x + (random() - 0.5) * 40, y + (random() - 0.5) * 40, 9, 9);
    }
    glow(g, SIZE * 0.5, SIZE * 0.95, 560, '#ff9a3a55');
    // darker toward the edges
    const edge = g.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.25, SIZE / 2, SIZE / 2, SIZE * 0.75);
    edge.addColorStop(0, '#00000000');
    edge.addColorStop(1, '#000000cc');
    g.fillStyle = edge;
    g.fillRect(0, 0, SIZE, SIZE);
  },
  netherscape(g, random) {
    gradient(g, [[0, '#1d0507'], [0.6, '#6a1410'], [1, '#b8390f']]);
    speckle(g, random, 32, ['#00000030', '#ff6a2a18', '#00000050'], 0.5);
    g.fillStyle = '#2a0a0c';
    for (let i = 0; i < 11; i++) {
      const width = 50 + random() * 90, x = random() * SIZE, height = 120 + random() * 420;
      g.fillRect(x, random() < 0.5 ? 0 : SIZE - height, width, height);
    }
    glow(g, SIZE * 0.3, SIZE * 1.02, 460, '#ffb03acc');
    glow(g, SIZE * 0.82, SIZE * 0.98, 360, '#ff7a1acc');
    for (let i = 0; i < 90; i++) {
      g.fillStyle = random() < 0.5 ? '#ffcf4a' : '#ff7a2a';
      g.fillRect(random() * SIZE, SIZE * 0.35 + random() * SIZE * 0.65, 6, 6);
    }
  },
  endscape(g, random) {
    gradient(g, [[0, '#07040d'], [1, '#1d1030']]);
    speckle(g, random, 8, ['#3a2660', '#241640', '#4d3580'], 0.12);
    for (let i = 0; i < 7; i++) {
      const x = random() * SIZE, y = SIZE * (0.4 + random() * 0.55), width = 120 + random() * 220;
      for (let row = 0; row < 5; row++) {
        g.fillStyle = row === 0 ? '#e9e6a8' : row % 2 ? '#bdb87a' : '#a8a36a';
        const w = width * (1 - row * 0.18);
        g.fillRect(x - w / 2, y + row * 18, w, 18);
      }
    }
    glow(g, SIZE * 0.5, SIZE * 0.3, 420, '#8a4ad055');
  },
};

export function paintScenery(name) {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  PAINTERS[name](canvas.getContext('2d'), seeded(name.length * 7919));
  return canvas;
}
