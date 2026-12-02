// Local Launcher — start/stop all your local websites from one dashboard.
// Zero dependencies. Run: node server.js  (dashboard: http://localhost:5000)
const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, execFile } = require('child_process');

const ROOT = process.env.PROJECTS_ROOT || 'E:\\Claude-Projects';
const DASH_PORT = 5000;
const PORT_START = 5001;
const STATE_FILE = path.join(__dirname, 'state.json');
const MAX_DEPTH = 6;
const SKIP = new Set(['node_modules', '.next', 'dist', 'build', '.git', '.output', '.tmp', 'public', '_tools', '.venv', '.cache', 'out']);

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

// ---------- static server mode (used for plain HTML sites) ----------
if (process.argv[2] === '--static') {
  const dir = path.resolve(process.argv[3]);
  const port = Number(process.argv[4]);
  http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    let f = path.join(dir, p);
    if (!f.startsWith(dir)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    fs.readFile(f, (err, data) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('404 Not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    });
  }).listen(port, () => console.log(`Static site ${dir} on http://localhost:${port}`));
  return;
}

// ---------- state ----------
let state = { ports: {}, hidden: [] };
try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; } catch {}
const saveState = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

// ---------- discovery ----------
function scan() {
  const found = [];
  const isInside = (dir) => found.some(p => dir === p.dir || dir.startsWith(p.dir + path.sep));
  function walk(dir, depth) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const names = new Set(entries.map(e => e.name));
    if (dir === __dirname) return;
    if (!isInside(dir)) {
      if (names.has('package.json')) {
        try {
          const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
          const dev = pkg.scripts && pkg.scripts.dev;
          if (dev) found.push({ dir, kind: kindOf(dev, pkg), script: dev });
        } catch {}
      }
      if (!isInside(dir) && names.has('index.html') && !names.has('package.json')) found.push({ dir, kind: 'static' });
    }
    if (depth >= MAX_DEPTH) return;
    for (const e of entries) {
      if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth + 1);
    }
  }
  walk(ROOT, 0);
  return found;
}
function kindOf(script, pkg) {
  const s = script.toLowerCase();
  if (s.includes('next')) return 'next';
  if (s.includes('vite')) return 'vite';
  if (s.includes('remotion')) return 'remotion';
  if (s.includes('hyperframes')) return 'hyperframes';
  return 'node';
}
// ---------- site title + logo detection ----------
const decode = s => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const readSafe = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
function findTitle(dir) {
  const files = ['index.html', 'public/index.html', 'src/app/layout.tsx', 'app/layout.tsx', 'src/app/layout.js', 'src/routes/__root.tsx', 'src/app/layout.jsx'];
  for (const f of files) {
    const t = readSafe(path.join(dir, f));
    if (!t) continue;
    const m = t.match(/<title>([^<]+)<\/title>/i) || t.match(/title:\s*(?:\{[^}]*?default:\s*)?["'`]([^"'`]{3,})["'`]/);
    if (m && !/\$\{|\{\{/.test(m[1])) return decode(m[1]);
  }
  try { const n = JSON.parse(readSafe(path.join(dir, 'package.json'))).name; if (n) return n; } catch {}
  return null;
}
const LOGO_SKIP = new Set(['node_modules', '.next', 'dist', '.vercel', '.output', 'build', '.git', 'final-frames', 'after-effects', 'out', '.cache', '.tmp']);
function findLogo(dir) {
  const cands = [];
  const add = (file, bonus = 0) => {
    const name = path.basename(file).toLowerCase(), ext = path.extname(name), rel = file.toLowerCase();
    if (!['.svg', '.png', '.webp', '.ico', '.jpg', '.jpeg'].includes(ext)) return;
    let s = 0;
    if (/^favicon\.svg$/.test(name)) s = 100; else if (/^(icon|logo-?icon)\.svg$/.test(name)) s = 90;
    else if (/logo.*\.svg$/.test(name)) s = 80; else if (/^favicon\.(png|webp)$/.test(name)) s = 70;
    else if (/logo/.test(name) && ext !== '.ico') s = 60; else if (/^(icon|apple-icon)[^/]*\.(png|webp)$/.test(name)) s = 50;
    else if (name === 'favicon.ico') s = 40; else return;
    if (/misuse|board|clear-space|variation|tagline|mockup/.test(rel)) s -= 100;
    if (/[\\/]work[\\/]|client|partner/.test(rel.replace(dir.toLowerCase(), ''))) s -= 100;
    if (/white|blanc|reverse|filigrane/.test(name)) s -= 5;
    const depth = path.relative(dir, file).split(path.sep).length;
    cands.push({ file, score: s + bonus - depth, dark: /white|blanc|reverse/.test(name) });
  };
  // declared <link rel="icon">
  const html = readSafe(path.join(dir, 'index.html'));
  const lm = html.match(/<link[^>]*rel=["'](?:shortcut )?icon["'][^>]*>/i);
  const hm = lm && lm[0].match(/href=["']([^"']+)["']/i);
  if (hm && !/^(https?:|data:)/.test(hm[1])) {
    const h = hm[1].split('?')[0].replace(/^\//, '');
    for (const base of [dir, path.join(dir, 'public')]) { const f = path.join(base, h); if (fs.existsSync(f)) { add(f, 15); break; } }
  }
  (function walk(d, depth) {
    let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 4 && !LOGO_SKIP.has(e.name) && !e.name.startsWith('.')) walk(f, depth + 1); }
      else { try { if (fs.statSync(f).size < 3e6) add(f); } catch {} }
    }
  })(dir, 0);
  cands.sort((a, b) => b.score - a.score);
  return cands.length && cands[0].score > 0 ? cands[0] : null;
}
const metaCache = new Map();
function metaFor(dir) {
  const c = metaCache.get(dir);
  if (c && Date.now() - c.at < 60000) return c;
  const logo = findLogo(dir);
  const m = { at: Date.now(), title: findTitle(dir), logo: logo && logo.file, logoDark: !!(logo && logo.dark) };
  metaCache.set(dir, m); return m;
}
const idOf = (dir) => path.relative(ROOT, dir).replace(/[\\/\s]+/g, '-').replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();

function listProjects() {
  const found = scan();
  const used = new Set(Object.values(state.ports));
  let changed = false;
  return found.map(p => {
    const id = idOf(p.dir);
    if (!state.ports[id]) {
      let port = PORT_START;
      while (used.has(port) || port === DASH_PORT) port++;
      state.ports[id] = port; used.add(port); changed = true;
    }
    const rel = path.relative(ROOT, p.dir).split(path.sep);
    if (changed) saveState();
    const meta = metaFor(p.dir);
    return { id, dir: p.dir, kind: p.kind, script: p.script, port: state.ports[id], client: rel[0], name: rel.slice(1).join(' / ') || rel[0], hidden: state.hidden.includes(id), title: meta.title, logoFile: meta.logo, hasLogo: !!meta.logo, logoDark: meta.logoDark };
  }).sort((a, b) => a.client.localeCompare(b.client) || a.name.localeCompare(b.name));
}

// ---------- process control ----------
const procs = new Map(); // id -> { child, logs[], startedAt }
function probe(port) {
  return new Promise(resolve => {
    const s = net.createConnection({ port, host: 'localhost' });
    s.setTimeout(400);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('timeout', () => { s.destroy(); resolve(false); });
    s.on('error', () => resolve(false));
  });
}
function stripPort(script) {
  return script.replace(/\s(--port|-p)(=|\s+)\d+/g, '');
}
function commandFor(p) {
  const bin = path.join(p.dir, 'node_modules', '.bin');
  const base = stripPort(p.script);
  const flag = p.kind === 'next' ? `-p ${p.port}` : `--port ${p.port}`;
  let cmd = `${base} ${flag}`;
  if (p.kind === 'vite') cmd += ' --strictPort';
  if (!fs.existsSync(path.join(p.dir, 'node_modules'))) cmd = `npm install && ${cmd}`;
  return { cmd, bin };
}
function log(entry, text) {
  entry.logs.push(...text.toString().replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split(/\r?\n/).filter(Boolean));
  if (entry.logs.length > 300) entry.logs.splice(0, entry.logs.length - 300);
}
async function start(id) {
  const p = listProjects().find(x => x.id === id);
  if (!p) throw new Error('Unknown project');
  if (procs.has(id)) return;
  if (await probe(p.port)) throw new Error(`Port ${p.port} is already in use by another program`);
  let child;
  if (p.kind === 'static') {
    child = spawn(process.execPath, [__filename, '--static', p.dir, String(p.port)], { windowsHide: true });
  } else {
    const { cmd, bin } = commandFor(p);
    child = spawn(cmd, { cwd: p.dir, shell: true, windowsHide: true, env: { ...process.env, PORT: String(p.port), BROWSER: 'none', PATH: bin + path.delimiter + process.env.PATH } });
  }
  const entry = { child, logs: [`> starting ${p.name} on port ${p.port}`], startedAt: Date.now() };
  procs.set(id, entry);
  child.stdout.on('data', d => log(entry, d));
  child.stderr.on('data', d => log(entry, d));
  child.on('exit', code => { log(entry, `> exited (code ${code})`); entry.exited = true; setTimeout(() => { if (procs.get(id) === entry) procs.delete(id); }, 0); entry.lastLogs = entry.logs; lastLogs.set(id, entry.logs); });
}
const lastLogs = new Map();
const SYS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const kill = pid => execFile(path.join(SYS32, 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], () => {});
function stop(id) {
  const entry = procs.get(id);
  if (entry) return kill(entry.child.pid);
  // Not started by this launcher run (e.g. launcher was restarted): stop whatever listens on the project's port.
  const port = state.ports[id];
  if (!port) return;
  execFile(path.join(SYS32, 'netstat.exe'), ['-ano', '-p', 'tcp'], (err, out) => {
    if (err) return;
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const c = line.trim().split(/\s+/);
      if (c[3] === 'LISTENING' && /:(\d+)$/.test(c[1]) && Number(c[1].match(/:(\d+)$/)[1]) === port) pids.add(c[4]);
    }
    pids.forEach(kill);
  });
}
const stopAll = () => [...procs.keys()].forEach(stop);
async function stopAllRunning() {
  for (const p of await snapshot()) if (p.status !== 'stopped') stop(p.id);
}

async function snapshot() {
  const list = listProjects();
  return Promise.all(list.map(async p => {
    const open = await probe(p.port);
    const own = procs.get(p.id);
    const status = own ? (open ? 'running' : 'starting') : (open ? 'external' : 'stopped');
    const { logoFile, script, ...pub } = p;
    return { ...pub, status, url: `http://localhost:${p.port}` };
  }));
}

// ---------- dashboard API ----------
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(obj)); };
http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = req.url.split('?')[0];
  try {
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }
    if (url === '/api/projects') return json(res, 200, { dashPort: DASH_PORT, projects: await snapshot() });
    let m;
    if (req.method === 'POST' && (m = url.match(/^\/api\/(start|stop|hide|unhide)\/(.+)$/))) {
      const [, act, id] = m;
      if (act === 'start') await start(id);
      if (act === 'stop') stop(id);
      if (act === 'hide' && !state.hidden.includes(id)) { state.hidden.push(id); saveState(); }
      if (act === 'unhide') { state.hidden = state.hidden.filter(x => x !== id); saveState(); }
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/stopall') { await stopAllRunning(); return json(res, 200, { ok: true }); }
    if ((m = url.match(/^\/api\/logo\/(.+)$/))) {
      const p = listProjects().find(x => x.id === m[1]);
      if (!p || !p.logoFile) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': MIME[path.extname(p.logoFile).toLowerCase()] || 'image/x-icon', 'cache-control': 'max-age=60' });
      return fs.createReadStream(p.logoFile).pipe(res);
    }
    if ((m = url.match(/^\/api\/logs\/(.+)$/))) {
      const e = procs.get(m[1]);
      return json(res, 200, { logs: e ? e.logs : (lastLogs.get(m[1]) || []) });
    }
    res.writeHead(404); res.end();
  } catch (e) { json(res, 400, { ok: false, error: e.message }); }
}).listen(DASH_PORT, () => console.log(`Local Launcher running → http://localhost:${DASH_PORT}`))
  .on('error', e => { if (e.code === 'EADDRINUSE') { console.log(`Launcher already running → http://localhost:${DASH_PORT}`); process.exit(0); } throw e; });

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stopAll(); setTimeout(() => process.exit(0), 600); });
process.on('exit', stopAll);
