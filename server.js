// ふたりの迷宮 — オンライン協力用サーバー
// 起動: npm install && npm start   （PORT 環境変数で待ち受けポートを変更、既定 8080）
// 各プレイヤーは自分の動きを送り、仕掛け（板・扉・鍵・レバー・クリア判定）はサーバーの World が判定して配信する。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { World } = require('./core.js');

const PORT = +process.env.PORT || 8080;
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/core.js': ['core.js', 'text/javascript; charset=utf-8'],
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
  const f = FILES[url.pathname];
  if (!f) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('見つかりません'); return; }
  fs.readFile(path.join(__dirname, f[0]), (err, buf) => {
    if (err) { res.writeHead(500); res.end(); return; }
    res.writeHead(200, { 'content-type': f[1], 'cache-control': 'no-cache' });
    res.end(buf);
  });
});

// 部屋: code -> { game, players: [ws|null, ws|null] }
const rooms = new Map();
const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}
const send = (ws, msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
function broadcast(room) {
  room.dirty = false;
  const snap = room.game.snapshot(Date.now());
  const online = room.players.map(p => !!p);
  room.players.forEach(p => send(p, { t: 'state', snap, online }));
}
// 位置の配信は1秒に20回まで（仕掛けが変わった時はすぐ送る）
setInterval(() => rooms.forEach(r => r.dirty && broadcast(r)), 50);

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', ws => {
  ws.alive = true; ws.room = null; ws.role = -1;
  ws.on('pong', () => { ws.alive = true; });
  // 1秒あたりの入力数を制限（連打・不正な大量送信対策）
  let budget = 60; const refill = setInterval(() => { budget = 60; }, 1000);

  ws.on('message', raw => {
    if (--budget < 0) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'create' && !ws.room) {
      const code = newCode();
      const room = { code, game: new World(0), players: [ws, null], dirty: false };
      rooms.set(code, room); ws.room = room; ws.role = 0;
      send(ws, { t: 'joined', code, role: 0 });
      broadcast(room);
      return;
    }
    if (m.t === 'join' && !ws.room) {
      const code = String(m.code || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
      const room = rooms.get(code);
      if (!room) { send(ws, { t: 'error', msg: `部屋「${code}」は見つからない` }); return; }
      const role = room.players.indexOf(null);
      if (role < 0) { send(ws, { t: 'error', msg: 'その部屋は満員です' }); return; }
      room.players[role] = ws; ws.room = room; ws.role = role;
      send(ws, { t: 'joined', code, role });
      room.game.say(-1, `${role === 0 ? 'あか' : 'あお'}が部屋に入った`);
      broadcast(room);
      return;
    }
    if (m.t === 'act' && ws.room) {
      ws.room.game.act(ws.role, String(m.a).slice(0, 8));
      broadcast(ws.room);
    }
    if (m.t === 'pos' && ws.room && m.epoch === ws.room.game.epoch) {
      const g = ws.room.game, v = g.ver;
      g.setPlayer(ws.role, m.p, Date.now());
      if (g.ver !== v) broadcast(ws.room); else ws.room.dirty = true;
    }
  });

  ws.on('close', () => {
    clearInterval(refill);
    const room = ws.room; if (!room) return;
    room.players[ws.role] = null;
    if (room.players.every(p => !p)) { rooms.delete(room.code); return; }
    room.game.say(-1, `${ws.role === 0 ? 'あか' : 'あお'}が切断した。同じコードで戻れます`);
    broadcast(room);
  });
});

// 切れた接続の掃除
setInterval(() => {
  wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); });
}, 30000);

server.listen(PORT, () => console.log(`ふたりの迷宮サーバー起動: http://localhost:${PORT}`));
