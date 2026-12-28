// node check.mjs : compares every .glb with manifest.json, then loads each one in a
// real browser with three.js (GLTFLoader + Meshopt + the shared WebP textures).
// Set CHROMIUM to a browser binary to choose one. Writes previews/threejs_agents.png.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const models = path.join(root, 'assets/models');
const manifest = JSON.parse(fs.readFileSync(path.join(models, 'manifest.json')));
const errors = [];
const bad = (n, t) => errors.push(`${n}: ${t}`);

function limit(m) {
  if (/surroundings|office_cat/.test(m.name)) return m.name.includes('cat') ? 5000 : 12000;
  if (m.name.startsWith('agents/')) return m.type === 'agent_rig' ? 1000 : 2000;    // a complete agent stays below 3000
  if (m.name.startsWith('furniture/')) return 8000;
  if (m.name.startsWith('decor/plants/') && m.size[1] > 0.6) return 10000;
  if (m.name.startsWith('decor/') && Math.max(...m.size) > 1.2) return 8000;      // as big as furniture
  if (/machines|architecture|tea_kitchen/.test(m.name)) return 4000;
  return 2400;                                  // guide value 2000, 20 % tolerance
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const files = [...new Set(manifest.models.map((m) => m.file))];
const onDisk = fs.readdirSync(models, { recursive: true }).filter((f) => f.endsWith('.glb'));
for (const f of onDisk) if (!files.includes(f)) bad(f, 'not in manifest');
if (new Set(manifest.models.map((m) => m.name)).size !== manifest.models.length) bad('manifest', 'duplicate names');

const total = {};
for (const file of files) {
  const doc = await io.read(path.join(models, file));
  const scene = doc.getRoot().listScenes()[0];
  if (doc.getRoot().listCameras().length) bad(file, 'contains a camera');
  const tops = scene.listChildren();
  const mine = manifest.models.filter((m) => m.file === file);
  if (tops.length !== mine.length) bad(file, `${tops.length} top nodes, ${mine.length} in manifest`);
  for (const m of mine) {
    if (!/^[a-z0-9_/]+$/.test(m.name)) bad(m.name, 'illegal name');
    const node = tops.find((n) => n.getName() === m.node);
    if (!node) { bad(m.name, 'node missing'); continue; }
    const names = new Set(), used = new Set();
    let tris = 0;
    node.traverse((n) => {
      names.add(n.getName());
      for (const p of n.getMesh()?.listPrimitives() ?? []) { tris += p.getIndices().getCount() / 3; used.add(p.getMaterial().getName()); }
    });
    total[m.name] = tris;
    if (used.size > (m.name.startsWith('agents/') ? 2 : 3)) bad(m.name, `${used.size} materials: ${[...used]}`);
    for (const a of m.anchors) if (!names.has(a)) bad(m.name, `anchor ${a} missing`);
    if (Math.abs(tris - m.triangles) > m.triangles * 0.02 + 2) bad(m.name, `${tris} triangles, manifest ${m.triangles}`);
    if (tris > limit(m)) bad(m.name, `${tris} triangles, limit ${limit(m)}`);
    if (m.type !== 'agent_rig' && !m.clips) {
      const b = getBounds(node);
      b.max.forEach((v, i) => { if (Math.abs(v - b.min[i] - m.size[i]) > 0.01) bad(m.name, `size axis ${i}: ${(v - b.min[i]).toFixed(3)} vs ${m.size[i]}`); });
      const p = m.placement[0];
      if (['floor', 'desk'].includes(p) && m.type !== 'floor' && m.type !== 'agent_body' && m.type !== 'surroundings' && Math.abs(b.min[1]) > 0.012) bad(m.name, `underside at ${b.min[1].toFixed(3)}`);
      if (p === 'wall' && m.type !== 'window' && Math.abs(b.min[2]) > 0.012) bad(m.name, `back at ${b.min[2].toFixed(3)}`);
    }
    if (m.clips) {
      const have = doc.getRoot().listAnimations().map((a) => a.getName()).sort().join();
      const want = m.clips.map((c) => c.name).sort().join();
      if (have !== want) bad(m.name, `clips ${have} vs ${want}`);
      for (const a of doc.getRoot().listAnimations()) {
        const end = Math.max(...a.listSamplers().map((s) => s.getInput().getMax([])[0]));
        const c = m.clips.find((x) => x.name === a.getName());
        if (c && Math.abs(end - c.seconds) > 0.02) bad(m.name, `${c.name} lasts ${end}`);
        // seamless loop: first and last key of every channel match
        if (c?.loop) for (const s of a.listSamplers()) {
          const o = s.getOutput(), n = o.getCount(), x = o.getElement(0, []), y = o.getElement(n - 1, []);
          const d = Math.min(Math.hypot(...x.map((v, i) => v - y[i])), Math.hypot(...x.map((v, i) => v + y[i])));
          if (d > 0.01) bad(m.name, `${c.name} does not loop (${d.toFixed(3)})`);
        }
      }
    }
  }
}

// ---- browser ----
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.html': 'text/html' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/three/') ? path.join(here, 'node_modules/three', u.slice(7)) : u === '/' ? path.join(here, 'check.html') : path.join(root, u);
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': mime[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(0);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--no-proxy-server'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 640 } });
page.on('pageerror', (e) => bad('browser', e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver|favicon/.test(m.text())) bad('browser', m.text()); });
page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) bad('browser', `${r.status()} ${r.url()}`); });
await page.goto(`http://localhost:${server.address().port}/`);
const seen = await page.evaluate((l) => window.loadAll(l), files);
for (const m of manifest.models) if (!seen.nodes.includes(m.node)) bad(m.name, 'not found in three.js');
await page.evaluate(() => window.showAgents());
fs.mkdirSync(path.join(root, 'previews'), { recursive: true });
await page.screenshot({ path: path.join(root, 'previews/threejs_agents.png') });
const rig = manifest.models.find((m) => m.type === 'agent_rig');
await page.setViewportSize({ width: 1800, height: 1150 });
await page.evaluate((c) => window.showClips('agents/agent_rig.glb', ['anthropic', 'openai', 'google'].map((b) => `agents/body_${b}.glb`), c, 7, 1.75, 2), rig.clips.map((c) => c.name));
await page.screenshot({ path: path.join(root, 'previews/threejs_clips.png') });
await page.setViewportSize({ width: 2100, height: 1320 });
await page.evaluate((b) => window.showLineUp(b, [['sit_idle', 0.6], ['code', 0.5], ['walk', 0.2]], [{ px: 215, h: 290 }, { px: 100, h: 150 }]),
  ['anthropic', 'openai', 'google', 'opencode', 'cursor']);
await page.screenshot({ path: path.join(root, 'previews/agents_five.png') });
const cat = manifest.models.find((m) => m.type === 'cat');
await page.setViewportSize({ width: 1400, height: 800 });
await page.evaluate(([f, c]) => window.showClips(f, [], c, 7, 0.75, 1), [cat.file, cat.clips.map((c) => c.name)]);
await page.screenshot({ path: path.join(root, 'previews/threejs_cat.png') });
await browser.close();
server.close();

const size = files.reduce((s, f) => s + fs.statSync(path.join(models, f)).size, 0);
console.log(`${manifest.models.length} models in ${files.length} files, ${(size / 1e6).toFixed(2)} MB, ${Object.values(total).reduce((a, b) => a + b)} triangles; three.js loaded ${seen.files} files, ${seen.textures} textures`);
console.log(errors.length ? errors.map((e) => 'FAIL ' + e).join('\n') : 'ALL CHECKS PASSED');
process.exit(errors.length ? 1 : 0);
