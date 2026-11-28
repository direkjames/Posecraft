# Developing

```powershell
npm install
npm run textures
npm run thumbs
npm run dev
npm test
npm run build
```

`npm run build` writes the site to `dist/`, including `sw.js` for offline use. Serve `dist/` from any static host over HTTPS.

| File | What it does |
|---|---|
| `src/geometry.js` | Skin texture mapping, joints, 3D outer layer |
| `src/rig.js` | Builds and poses the character |
| `src/studio.js` | Rendering: lights, soft shadows, glow, film effects |
| `src/presets.js` | Lighting looks and backgrounds |
| `src/pose.js` | Joint limits and preset poses |
| `src/camera.js` | Shot sizes, angles, lenses, picture shapes |
| `src/templates.js` | Ready-made scenes |
| `src/world.js` | Ground, props, particles, outline data |
| `src/worldview.js` | Their 3D objects |
| `src/scenery.js` | Painted scenery backgrounds |
| `src/props.js` | Item shapes and grips |
| `src/textures.js` | Loads the item textures |
| `tools/get-textures.mjs` | Copies those textures out of a Minecraft jar |
| `src/scene.js` | Scene and backup files, checking and merging |
| `src/store.js` | Autosave storage |
| `src/cast.js` | Players, their positions, undo snapshots |
| `src/saved.js` | Saved poses and cameras |
| `src/lookup.js` | Username to skin |
| `src/main.js` | Controls |
| `tools/make-thumbs.mjs` | Renders the pictures on the pose, lighting and template buttons |

Files added to `public/` must also be listed in `vite.config.js`, or they are not available offline.

`npm run textures` fills `src/mc/` from your 26.3 jar (or pass a jar path after `--`). Those files are Mojang's: they are ignored by git, and a build that includes them must not be published openly.

`npm run thumbs` needs Edge or Chrome and takes a few minutes. Run it after changing a pose, lighting look or template. Pose and lighting pictures are in `src/thumbs/` and committed. Template pictures show game textures, so they go to `src/mc/thumbs/`, which git ignores; without them the template buttons show names only.
