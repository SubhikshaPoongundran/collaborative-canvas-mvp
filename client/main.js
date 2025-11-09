// ===== Local drawing always works =====
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const colorEl = document.getElementById('color');
const widthEl = document.getElementById('width');

let myColor = colorEl ? colorEl.value : '#1f6feb';
colorEl?.addEventListener('input', () => (myColor = colorEl.value));

const dpr = Math.max(1, window.devicePixelRatio || 1);
function resize() {
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

let drawing = false;
let last = null;

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  drawing = true;
  last = getPos(e);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = myColor;
  ctx.lineWidth = +(widthEl?.value || 4);
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);
});

canvas.addEventListener('pointermove', (e) => {
  const p = getPos(e);
  if (!drawing) {
    // send cursor if socket up
    sendSafe({ type: 'cursor', x: p.x, y: p.y });
    return;
  }
  ctx.lineTo(p.x, p.y);
  ctx.stroke();
  // Buffer for WS
  outBuf.push(enrich(p));
  if (performance.now() - lastFlush > 16 || outBuf.length >= 8) flush();
});

function endStroke() {
  if (!drawing) return;
  drawing = false;
  flush();
  sendSafe({ type: 'op', op: { id: opId, seq: -1, kind: 'stroke', color: myColor, width: +(widthEl?.value || 4), pts: [] } });
}
canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);

function getPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
function enrich(p) { return { x: p.x, y: p.y, t: Date.now() }; }
function uid() { return Math.random().toString(36).slice(2, 10); }

// ===== WebSocket (optional; won’t break drawing if down) =====
let ws = null;
let wsReady = false;

try {
  ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws');
  ws.addEventListener('open', () => { wsReady = true; });
  ws.addEventListener('close', () => { wsReady = false; });
  ws.addEventListener('error', (e) => { console.warn('WS error', e); wsReady = false; });
  ws.addEventListener('message', (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === 'op') applyRemoteSegment(msg.op);
      if (msg.type === 'welcome') renderPresence(msg.users, msg.userId, msg.color);
      if (msg.type === 'presence/join' || msg.type === 'presence/leave') renderPresence();
      if (msg.type === 'cursor') moveCursor(msg.userId, msg.x, msg.y);
    } catch (err) { console.error(err); }
  });
} catch (err) {
  console.warn('WebSocket failed to initialize. Local drawing still works.', err);
}

function sendSafe(msg) {
  if (ws && wsReady && ws.readyState === 1) {
    try { ws.send(JSON.stringify(msg)); } catch (e) { /* ignore */ }
  }
}

// Outgoing stroke micro-batch
let opId = uid();
let seq = 0;
let outBuf = [];
let lastFlush = 0;
function flush() {
  if (!outBuf.length) return;
  sendSafe({ type: 'op', op: { id: opId, seq: seq++, kind: 'stroke', color: myColor, width: +(widthEl?.value || 4), pts: outBuf } });
  outBuf = [];
  lastFlush = performance.now();
}

// Remote stroke rendering
const remoteStrokes = new Map();
function applyRemoteSegment(op) {
  if (op.kind !== 'stroke') return;
  let s = remoteStrokes.get(op.id);
  if (!s) { s = { last: null, color: op.color, width: op.width }; remoteStrokes.set(op.id, s); }
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = op.color;
  ctx.lineWidth = op.width;
  ctx.beginPath();
  for (const pt of op.pts) {
    if (!s.last) { ctx.moveTo(pt.x, pt.y); s.last = pt; continue; }
    ctx.moveTo(s.last.x, s.last.y);
    ctx.lineTo(pt.x, pt.y);
    s.last = pt;
  }
  ctx.stroke();
  ctx.restore();
  if (op.seq === -1) remoteStrokes.delete(op.id);
}

// Presence & cursors (no-op if elements missing)
const presenceMap = new Map();
function renderPresence(users, me, myCol) {
  if (users) {
    presenceMap.clear();
    users.forEach(u => presenceMap.set(u.userId, u.color));
  }
  const el = document.getElementById('presence');
  if (!el) return;
  el.innerHTML = '';
  for (const [id, color] of presenceMap.entries()) {
    const b = document.createElement('div'); b.className = 'badge';
    const d = document.createElement('span'); d.className = 'dot'; d.style.background = color;
    b.appendChild(d); b.appendChild(document.createTextNode(id === me ? 'You' : id));
    el.appendChild(b);
  }
}
const cursorsLayer = document.getElementById('cursors');
const cursorEls = new Map();
function moveCursor(id, x, y) {
  if (!cursorsLayer) return;
  let el = cursorEls.get(id);
  if (!el) {
    const dot = document.createElement('div'); dot.className = 'cursor';
    const label = document.createElement('div'); label.className = 'cursor-label'; label.textContent = id;
    const wrap = document.createElement('div'); wrap.style.position='absolute';
    wrap.appendChild(dot); wrap.appendChild(label);
    cursorsLayer.appendChild(wrap);
    el = { wrap, dot, label };
    cursorEls.set(id, el);
  }
  el.wrap.style.transform = `translate(${x}px, ${y}px)`;
}
