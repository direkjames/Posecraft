// Renders the button pictures by driving the app in headless Edge or Chrome.
// Run again after adding or changing a pose, lighting look or template: npm run thumbs
// Poses and lights go to src/thumbs/. Templates show game textures, so they go to src/mc/thumbs/ (not in git).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const browser = process.argv[2] ?? [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(existsSync);
if (!browser) throw new Error('Pass the path of Edge or Chrome: npm run thumbs -- <path>');

// not watching: writing the pictures must not reload the page that is drawing them
const server = await createServer({ root, server: { port: 5198, hmr: false, watch: null }, logLevel: 'error' });
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'posecraft-thumbs-'));
const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--enable-gpu', '--ignore-gpu-blocklist', 'about:blank']);

try {
  const url = await new Promise(resolve => child.stderr.on('data', d => { const m = /ws:\/\/\S+/.exec(d); if (m) resolve(m[0]); }));
  const socket = new WebSocket(url);
  await new Promise(resolve => { socket.onopen = resolve; });
  let id = 0, session;
  const waiting = new Map();
  socket.onmessage = e => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)(m); };
  const send = (method, params = {}, sessionId = session) => new Promise((resolve, reject) => {
    waiting.set(++id, m => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const js = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, undefined);
  ({ sessionId: session } = await send('Target.attachToTarget', { targetId, flatten: true }, undefined));
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://localhost:5198/' });
  await sleep(6000);
  // keep pictures instead of downloading them
  await js(`window.grabbed=null;HTMLAnchorElement.prototype.click=function(){fetch(this.href).then(r=>r.blob()).then(b=>{const f=new FileReader();f.onload=()=>grabbed=f.result;f.readAsDataURL(b)})}`);

  const save = async (folder, name, width) => {
    // a small picture is enough: borrow one of the size buttons
    await js(`(()=>{const b=document.querySelector('[data-size]');b.dataset.size=${width * 2};b.click();window.grabbed=null;document.querySelector('#take').click()})()`);
    for (let i = 0; i < 300 && !(await js('window.grabbed')); i++) await sleep(100);
    const data = await js(`(async()=>{const i=new Image();i.src=grabbed;await i.decode();const c=document.createElement('canvas');c.width=${width};c.height=Math.round(${width}*i.height/i.width);const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(i,0,0,c.width,c.height);return c.toDataURL('image/webp',0.86)})()`);
    writeFileSync(join(folder, `${name.replaceAll(' ', '-')}.webp`), Buffer.from(data.split(',')[1], 'base64'));
  };
  const keys = attribute => js(`[...document.querySelectorAll('[data-${attribute}]')].map(b=>b.getAttribute('data-${attribute}'))`);
  const out = join(root, 'src/thumbs'), secret = join(root, 'src/mc/thumbs');
  for (const folder of [out, secret]) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder, { recursive: true }); }

  // lighting looks, each on the same close view
  await click('[data-shape="1:1"]');
  await click('[data-side=left34]');
  await click('[data-pose="Stand"]');
  await click('[data-shot=bust]');
  for (const name of await keys('light')) {
    await click(`[data-light="${name}"]`);
    await save(out, `light-${name}`, 180);
  }

  // poses, on nothing, so the picture suits light and dark
  await click('[data-light=golden]');
  await click('[data-bg=clear]');
  await click('#floor');
  const groups = await keys('pose-group');
  for (const group of groups.filter(g => g !== 'Duo')) {
    await click(`[data-pose-group="${group}"]`);
    for (const name of await keys('pose')) {
      await click(`#poses [data-pose="${name}"]`);
      await click('#view');
      await click('[data-side=left34]');
      await click('[data-shot=full]');
      await save(out, `pose-${name}`, 180);
    }
  }
  await click('#add-player');
  await click('#cast li:first-child button');
  await click('[data-pose-group=Duo]');
  for (const name of await keys('pose')) {
    await click(`#poses [data-pose="${name}"]`);
    await click('#view');
    await save(out, `duo-${name}`, 180);
  }

  // templates replace the whole scene, so they come last
  await click('#remove-player');
  if (!existsSync(join(root, 'src/mc/dirt.png'))) console.log('No textures: templates skipped. Run "npm run textures" first.');
  else {
    for (const name of await keys('template')) {
      await click(`[data-template="${name}"]`);
      await sleep(1200);
      await save(secret, `template-${name}`, 320);
    }
  }
  console.log(`${readdirSync(out).length} pose and light pictures, ${readdirSync(secret).length} template pictures`);
} finally {
  child.kill();
  await server.close();
  setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* the browser still holds it */ } process.exit(); }, 500);
}
