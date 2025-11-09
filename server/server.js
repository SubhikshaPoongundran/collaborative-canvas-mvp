import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const PORT = process.env.PORT || 3000;

// Serve client
app.use(express.static(path.join(__dirname, '..', 'client')));

// Presence
const PALETTE = ['#e11d48','#f59e0b','#10b981','#3b82f6','#8b5cf6','#ef4444','#22c55e','#14b8a6','#f97316'];
let colorIdx = 0;
const clients = new Map(); // id -> { ws, color }

// Global undo/redo state (server-authoritative)
const strokeVisibility = new Map(); // id -> boolean
const undoOrder = []; // stroke ids in acceptance order (on finalize)
const redoStack = []; // ids

function uid(){ return Math.random().toString(36).slice(2,10); }
function broadcast(msg, except){
  const s = JSON.stringify(msg);
  for (const [id, c] of clients) {
    if (id === except) continue;
    try { c.ws.send(s); } catch {}
  }
}

wss.on('connection', (ws) => {
  const userId = uid();
  const color = PALETTE[colorIdx++ % PALETTE.length];
  clients.set(userId, { ws, color });

  ws.send(JSON.stringify({
    type: 'welcome',
    userId,
    color,
    users: [...clients.entries()].map(([id, c]) => ({ userId: id, color: c.color }))
  }));
  broadcast({ type: 'presence/join', userId, color }, userId);

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.type === 'cursor') {
      broadcast({ type: 'cursor', userId, x: msg.x, y: msg.y }, userId);
    }

    if (msg.type === 'op' && msg.op?.kind === 'stroke') {
      const payload = { type: 'op', op: { ...msg.op, userId } };
      broadcast(payload);
      try { ws.send(JSON.stringify(payload)); } catch {}

      // When a stroke is finalized, track it for undo/redo
      if (msg.op.seq === -1) {
        if (!strokeVisibility.has(msg.op.id)) {
          strokeVisibility.set(msg.op.id, true);
          undoOrder.push(msg.op.id);
          redoStack.length = 0; // new op clears redo
        }
      }
    }

    if (msg.type === 'undo') {
      // find last visible stroke
      for (let i = undoOrder.length - 1; i >= 0; i--) {
        const id = undoOrder[i];
        if (strokeVisibility.get(id)) {
          strokeVisibility.set(id, false);
          redoStack.push(id);
          const vis = { type: 'op', op: { kind: 'visibility', target: id, visible: false } };
          broadcast(vis); try { ws.send(JSON.stringify(vis)); } catch {}
          break;
        }
      }
    }

    if (msg.type === 'redo') {
      const id = redoStack.pop();
      if (id) {
        strokeVisibility.set(id, true);
        const vis = { type: 'op', op: { kind: 'visibility', target: id, visible: true } };
        broadcast(vis); try { ws.send(JSON.stringify(vis)); } catch {}
      }
    }
  });

  ws.on('close', () => {
    clients.delete(userId);
    broadcast({ type: 'presence/leave', userId });
  });
});

server.listen(PORT, () => {
  console.log(`\n✔ Server running at http://localhost:${PORT}`);
  console.log('   Open that URL in two tabs to test (Brush, Eraser, Undo, Redo).');
});
