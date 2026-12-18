// Nightsky building: a small self-hosted server.
// Serves the client app (/), the admin app (/admin), photos and a JSON API backed by SQLite (node:sqlite, no native deps).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = +process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const ADMIN_USER = process.env.ADMIN_USER || '';
const ADMIN_PASS = process.env.ADMIN_PASS || '';
const CLIENT_USER = process.env.CLIENT_USER || '';
const CLIENT_PASS = process.env.CLIENT_PASS || '';
const COLLECTIONS = new Set(['rooms', 'assets', 'issues', 'pat', 'resets', 'config']);
const PUBLIC = path.join(__dirname, 'public');
const VENDOR = { '/vendor/qrcode.js': path.join(__dirname, 'node_modules/qrcode-generator/dist/qrcode.js') };
const MAX_PHOTO = 12e6;

fs.mkdirSync(PHOTO_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'building.db'));
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS docs(col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(col,id));
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL);
INSERT OR IGNORE INTO meta(k,v) VALUES('rev',0);
INSERT OR IGNORE INTO meta(k,v) VALUES('issueNo',1000);`);

const q = {
  all: db.prepare('SELECT col,id,data FROM docs'),
  allCol: db.prepare('SELECT id,data FROM docs WHERE col=?'),
  count: db.prepare('SELECT COUNT(*) n FROM docs WHERE col=?'),
  get: db.prepare('SELECT data FROM docs WHERE col=? AND id=?'),
  put: db.prepare('INSERT INTO docs(col,id,data,updated_at) VALUES(?,?,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at'),
  del: db.prepare('DELETE FROM docs WHERE col=? AND id=?'),
  meta: db.prepare('SELECT v FROM meta WHERE k=?'),
  inc: db.prepare('UPDATE meta SET v=v+1 WHERE k=?'),
  setMeta: db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v'),
};
const rev = () => q.meta.get('rev').v;
const bump = () => { q.inc.run('rev'); return rev(); };
const nextIssueRef = () => { q.inc.run('issueNo'); return 'IS-' + q.meta.get('issueNo').v; };
const newId = () => crypto.randomBytes(10).toString('hex');
const now = () => new Date().toISOString();
const put = (col, id, doc) => q.put.run(col, id, JSON.stringify(doc), now());
const list = col => q.allCol.all(col).map(r => ({ ...JSON.parse(r.data), id: r.id }));

// Rooms from the architect's floor plan (BW_500, Moving Still Architecture), drawn as public/plan.webp (2200 x 2082 px).
// [code, name, type, [x, y, w, h] on the plan in px]
const PLAN_VERSION = 2;
const ROOMS = [
  ['ST-01', 'Stage 1', 'Stage', [481, 44, 1321, 1012]],
  ['ST-02', 'Stage 2', 'Stage', [121, 1252, 997, 727]],
  ['ST-03', 'Workshop', 'Stage', [1356, 1084, 774, 907]],
  ['MF-01', 'Multifunction 1', 'Multifunction room', [128, 532, 135, 270]],
  ['MF-02', 'Multifunction 2', 'Multifunction room', [128, 825, 135, 236]],
  ['MF-03', 'Multifunction 3', 'Multifunction room', [470, 1140, 122, 90]],
  ['MF-04', 'Multifunction 4', 'Multifunction room', [596, 1140, 128, 90]],
  ['MF-05', 'Multifunction 5', 'Multifunction room', [728, 1140, 180, 90]],
  ['MF-06', 'Multifunction 6', 'Multifunction room', [913, 1140, 209, 90]],
  ['GR-01', 'Green Room 1', 'Green room', [1172, 1208, 99, 101]],
  ['GR-02', 'Green Room 2', 'Green room', [1172, 1309, 99, 90]],
  ['GR-03', 'Green Room 3', 'Green room', [1172, 1399, 99, 90]],
  ['GR-04', 'Green Room 4', 'Green room', [1172, 1601, 99, 101]],
  ['GR-05', 'Green Room 5', 'Green room', [1172, 1702, 99, 97]],
  ['GR-06', 'Green Room 6', 'Green room', [1172, 1799, 99, 94]],
  ['CS-01', 'Reception', 'Communal', [121, 427, 142, 61]],
  ['CS-02', 'Security Office', 'Communal', [121, 490, 142, 36]],
  ['CS-03', 'Kitchenette', 'Communal', [121, 38, 191, 79]],
  ['CS-04', 'Gender Neutral WCs', 'Communal', [326, 38, 144, 259]],
  ['CS-05', 'Accessible WC', 'Communal', [344, 359, 126, 50]],
  ['CS-06', 'Foyer', 'Communal', [267, 494, 198, 562]],
  ['CS-07', 'Gender Neutral WC', 'Communal', [1172, 1489, 99, 50]],
  ['CS-08', 'Accessible WC', 'Communal', [1172, 1538, 99, 63]],
  ['CS-09', 'Fire Escape', 'Fire escape', [112, 1133, 146, 108]],
  ['CS-10', 'Fire Escape', 'Fire escape', [60, 1882, 202, 135]],
  ['CS-11', 'Fire Escape', 'Fire escape', [1230, 22, 90, 54]],
  ['CS-12', 'Fire Escape', 'Fire escape', [1162, 1972, 79, 79]],
  ['CS-13', 'Fire Escape', 'Fire escape', [2040, 1961, 68, 79]],
  ['NS-01', 'Plant Room 1', 'Non-hireable', [334, 420, 135, 68]],
  ['NS-02', 'Plant Room 2', 'Non-hireable', [121, 1102, 137, 32]],
  ['NS-03', 'Plant Room 3', 'Non-hireable', [375, 1140, 90, 90]],
  ['NS-04', 'Plant Room 4', 'Non-hireable', [1172, 1165, 99, 36]],
  ['NS-05', 'Plant Room 5', 'Non-hireable', [1610, 1088, 238, 70]],
  ['NS-06', 'Nightsky Office', 'Non-hireable', [121, 121, 191, 187]],
  ['NS-07', 'Cleaners Store', 'Non-hireable', [393, 303, 76, 38]],
  ['NS-08', 'Cleaners Store', 'Non-hireable', [1246, 1975, 119, 36]],
];
// Names the first version (simple website plan) used, mapped to the real room codes so their ids, reset lists and history carry over.
const OLD = { 'Stage 1': 'ST-01', 'Stage 2': 'ST-02', 'Workshop': 'ST-03', 'Kitchenette': 'CS-03', 'Entrance & corridors': 'CS-06' };
for (let i = 1; i <= 6; i++) { OLD[`Multifunction room ${i}`] = `MF-0${i}`; OLD[`Green room ${i}`] = `GR-0${i}`; }

q.setMeta.run('planVersion', q.meta.get('planVersion')?.v || 0);
if (q.meta.get('planVersion').v < PLAN_VERSION) {
  const existing = list('rooms');
  const used = new Set([...list('assets'), ...list('issues'), ...list('resets')].map(x => x.roomId));
  const byCode = new Map();
  db.exec('BEGIN');
  try {
    for (const r of existing) {
      const code = r.code || OLD[r.name];
      if (code && ROOMS.some(x => x[0] === code) && !byCode.has(code)) { byCode.set(code, r); continue; }
      if (!r.code && /^WC \d+$/.test(r.name) && !used.has(r.id)) { q.del.run('rooms', r.id); continue; }
      put('rooms', r.id, { ...r, plan: null }); // a room the plan doesn't know: keep it, off the map
    }
    ROOMS.forEach(([code, name, type, plan], i) => {
      const old = byCode.get(code);
      put('rooms', old?.id || newId(), { reset: [], notes: '', createdAt: now(), ...(old || {}), id: undefined, code, name, type, plan, order: (i + 1) * 10 });
    });
    q.setMeta.run('planVersion', PLAN_VERSION);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };

function send(res, code, body, type = 'application/json', extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(buf);
}

function creds(req) {
  const m = /^Basic (.+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const [u, ...p] = Buffer.from(m[1], 'base64').toString().split(':');
  return { u, p: p.join(':') };
}
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const match = (c, u, p) => !!c && (eq(c.u, u) & eq(c.p, p)) === 1;
const isAdmin = req => !ADMIN_USER || match(creds(req), ADMIN_USER, ADMIN_PASS);
const isClient = req => !CLIENT_USER || match(creds(req), CLIENT_USER, CLIENT_PASS) || (ADMIN_USER && match(creds(req), ADMIN_USER, ADMIN_PASS));

function readRaw(req, limit) {
  return new Promise((ok, no) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { no(new Error('Upload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', no);
  });
}
async function readBody(req, limit = 2e6) {
  const buf = await readRaw(req, limit);
  try { const v = JSON.parse(buf.toString() || '{}'); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; return v; }
  catch { throw new Error('Body must be a JSON object'); }
}

function snapshot() {
  const out = {}; for (const c of COLLECTIONS) out[c] = {};
  for (const r of q.all.all()) if (out[r.col]) out[r.col][r.id] = JSON.parse(r.data);
  return out;
}
const str = (v, n) => String(v ?? '').trim().slice(0, n);

// What the client app may see: rooms with their reset lists, and assets' public fields. No issues or PAT history.
function publicData() {
  const cfg = JSON.parse(q.get.get('config', 'main')?.data || '{}');
  return {
    rev: rev(),
    site: { name: cfg.name || 'Nightsky Studios', notice: cfg.clientNotice || '' },
    rooms: list('rooms').map(r => ({ id: r.id, code: r.code || '', name: r.name, type: r.type, plan: r.plan, order: r.order, reset: r.reset || [] })),
    assets: list('assets').map(a => ({ id: a.id, tag: a.tag, name: a.name, category: a.category, roomId: a.roomId })),
    open: list('issues').filter(i => i.status !== 'resolved').map(i => ({ ref: i.ref, roomId: i.roomId, assetId: i.assetId, title: i.title, status: i.status, createdAt: i.createdAt })),
  };
}

const PRI = new Set(['low', 'normal', 'urgent']);
function photoIds(v) { return (Array.isArray(v) ? v : []).filter(p => /^[a-f0-9]{20}$/.test(p) && fs.existsSync(path.join(PHOTO_DIR, p + '.jpg'))).slice(0, 8); }

async function report(req, res) {
  const b = await readBody(req);
  const room = b.roomId && q.get.get('rooms', String(b.roomId));
  if (!room) return send(res, 400, { error: 'Pick the room the problem is in.' });
  const title = str(b.title, 140);
  if (!title) return send(res, 400, { error: 'Say what the problem is.' });
  const asset = b.assetId ? q.get.get('assets', String(b.assetId)) : null;
  const issue = {
    ref: nextIssueRef(), roomId: String(b.roomId), assetId: asset ? String(b.assetId) : '', title,
    desc: str(b.desc, 4000), priority: PRI.has(b.priority) ? b.priority : 'normal', status: 'open',
    reporter: str(b.reporter, 120), contact: str(b.contact, 160), photos: photoIds(b.photos),
    source: str(b.source, 20) || 'report', createdAt: now(), log: [],
  };
  const id = newId(); put('issues', id, issue);
  return send(res, 200, { rev: bump(), ref: issue.ref });
}

async function resetCheck(req, res) {
  const b = await readBody(req);
  const r = b.roomId && q.get.get('rooms', String(b.roomId));
  if (!r) return send(res, 400, { error: 'Pick a room.' });
  const room = JSON.parse(r.data);
  const items = (room.reset || []).map((it, i) => { const c = (b.checks || [])[i] || {}; const found = Number.isFinite(+c.found) ? Math.max(0, Math.round(+c.found)) : 0; return { item: it.item, qty: +it.qty || 1, found, ok: found >= (+it.qty || 1) }; });
  const doc = { roomId: String(b.roomId), by: str(b.by, 120), notes: str(b.notes, 2000), checks: items, missing: items.filter(c => !c.ok).length, createdAt: now() };
  put('resets', newId(), doc);
  let ref = '';
  if (doc.missing) {
    // Missing items become an issue on the room, so they show up with everything else that needs fixing.
    const lines = items.filter(c => !c.ok).map(c => `${c.item}: ${c.found} of ${c.qty}`);
    ref = nextIssueRef();
    put('issues', newId(), { ref, roomId: doc.roomId, assetId: '', title: `Room reset: ${doc.missing} item${doc.missing > 1 ? 's' : ''} missing or short`, desc: lines.join('\n') + (doc.notes ? '\n\n' + doc.notes : ''), priority: 'normal', status: 'open', reporter: doc.by, contact: '', photos: photoIds(b.photos), source: 'reset', createdAt: now(), log: [] });
  }
  return send(res, 200, { rev: bump(), missing: doc.missing, ref });
}

async function photoUpload(req, res) {
  const type = (req.headers['content-type'] || '').split(';')[0];
  if (!/^image\/(jpeg|png|webp)$/.test(type)) return send(res, 415, { error: 'Photos must be JPEG, PNG or WebP.' });
  const buf = await readRaw(req, MAX_PHOTO);
  if (buf.length < 100) return send(res, 400, { error: 'That photo is empty.' });
  // Check the magic bytes, not just the header. The client converts everything to JPEG before upload.
  const jpg = buf[0] === 0xff && buf[1] === 0xd8, png = buf.slice(0, 4).toString('hex') === '89504e47', webp = buf.slice(8, 12).toString() === 'WEBP';
  if (!jpg && !png && !webp) return send(res, 415, { error: 'That file is not an image.' });
  const id = newId();
  fs.writeFileSync(path.join(PHOTO_DIR, id + '.jpg'), buf);
  return send(res, 200, { id });
}

function deletePhotos(ids) { for (const p of ids || []) if (/^[a-f0-9]{20}$/.test(p)) fs.rm(path.join(PHOTO_DIR, p + '.jpg'), { force: true }, () => {}); }

async function adminApi(req, res, col, id) {
  if (col === 'rev' && req.method === 'GET') return send(res, 200, { rev: rev() });
  if (col === 'all' && req.method === 'GET') return send(res, 200, { rev: rev(), data: snapshot() });
  if (col === 'export' && req.method === 'GET') {
    const name = `nightsky-building-backup-${new Date().toISOString().slice(0, 10)}.json`;
    return send(res, 200, JSON.stringify({ exportedAt: now(), issueNo: q.meta.get('issueNo').v, data: snapshot() }, null, 2), 'application/json', { 'Content-Disposition': `attachment; filename="${name}"` });
  }
  if (col === 'import' && req.method === 'POST') {
    const body = await readBody(req, 50e6); const data = body.data || body;
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM docs');
      for (const c of COLLECTIONS) for (const [k, v] of Object.entries(data[c] || {})) put(c, k, v);
      if (Number.isInteger(body.issueNo)) q.setMeta.run('issueNo', body.issueNo);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return send(res, 200, { rev: bump() });
  }
  if (!COLLECTIONS.has(col) || !id || !/^[\w.-]{1,80}$/.test(id)) return send(res, 404, { error: 'Not found' });
  if (req.method === 'GET') { const r = q.get.get(col, id); return r ? send(res, 200, JSON.parse(r.data)) : send(res, 404, { error: 'Not found' }); }
  if (req.method === 'PUT' || req.method === 'PATCH') {
    const body = await readBody(req);
    let doc = body;
    const r = q.get.get(col, id);
    if (req.method === 'PATCH') { if (!r) return send(res, 404, { error: 'Not found' }); doc = { ...JSON.parse(r.data), ...body }; }
    if (col === 'issues' && !doc.ref) { const old = r && JSON.parse(r.data); doc.ref = old?.ref || nextIssueRef(); }
    put(col, id, doc);
    return send(res, 200, { rev: bump(), doc });
  }
  if (req.method === 'DELETE') {
    const r = q.get.get(col, id);
    if (r && col === 'issues') deletePhotos(JSON.parse(r.data).photos);
    q.del.run(col, id); return send(res, 200, { rev: bump() });
  }
  return send(res, 405, { error: 'Method not allowed' });
}

function serveFile(res, file, cache) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream', cache ? { 'Cache-Control': cache } : {});
  });
}
function serveStatic(req, res, pathname) {
  if (VENDOR[pathname]) return serveFile(res, VENDOR[pathname], 'max-age=86400');
  const rel = pathname === '/' ? 'index.html' : pathname === '/admin' || pathname === '/admin/' ? 'admin.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  serveFile(res, file);
}
const deny = (res, realm) => { res.writeHead(401, { 'WWW-Authenticate': `Basic realm="${realm}"` }); res.end('Sign in required'); };

http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/healthz') return send(res, 200, { ok: true });
    const parts = pathname.split('/');
    const adminArea = pathname === '/admin' || pathname.startsWith('/admin/') || pathname === '/admin.html' || pathname === '/admin.js' || (parts[1] === 'api' && parts[2] !== 'public');
    if (adminArea) { if (!isAdmin(req)) return deny(res, 'Nightsky building admin'); }
    else if (!isClient(req)) return deny(res, 'Nightsky building');

    if (parts[1] === 'api' && parts[2] === 'public') {
      const what = parts[3];
      if (what === 'data' && req.method === 'GET') return send(res, 200, publicData());
      if (what === 'report' && req.method === 'POST') return await report(req, res);
      if (what === 'reset' && req.method === 'POST') return await resetCheck(req, res);
      if (what === 'photos' && req.method === 'POST') return await photoUpload(req, res);
      return send(res, 404, { error: 'Not found' });
    }
    if (parts[1] === 'api') {
      if (parts[2] === 'photos' && req.method === 'POST') return await photoUpload(req, res);
      return await adminApi(req, res, parts[2], parts[3]);
    }
    if (parts[1] === 'photos' && req.method === 'GET') {
      // Photo ids are random, but only admins can browse issues, so only admins get photos.
      if (!isAdmin(req)) return deny(res, 'Nightsky building admin');
      const m = /^([a-f0-9]{20})\.jpg$/.exec(parts[2] || '');
      return m ? serveFile(res, path.join(PHOTO_DIR, m[1] + '.jpg'), 'private, max-age=31536000, immutable') : send(res, 404, 'Not found', 'text/plain');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
    serveStatic(req, res, pathname);
  } catch (e) {
    send(res, 400, { error: e.message || 'Bad request' });
  }
}).listen(PORT, () => console.log(`Nightsky building listening on :${PORT}, data in ${DATA_DIR}`));
