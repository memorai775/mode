// Blade & Bullet Arena のオンライン対戦サーバー
// - ゲームのページ（index.html と js/）を配信する
// - WebSocket でプレイヤーの動きや攻撃を同じルームの全員に中継する
// - キル数・勝敗はサーバーが管理する
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.join(__dirname, '..');
const MAX_PLAYERS = 8;
const MAX_MSG = 8 * 1024;
const RESTART_DELAY = 10000;
const COLORS = ['#5a8fc8', '#b8504a', '#c69a3e', '#6f9a5e', '#8a78ae', '#c47a3c', '#a8607a', '#4f8f86'];

// ---------- ページの配信（index.html と js/ の中だけ） ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/') url = '/index.html';
  const ok = url === '/index.html' || /^\/js\/[a-z]+\.js$/.test(url);
  if (!ok) { res.writeHead(404); res.end('not found'); return; }
  fs.readFile(path.join(ROOT, url), (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(url)], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- ルーム ----------
const rooms = new Map(); // 名前 → { players: Map(id → player), killTarget, ended }
let nextId = 1;

function getRoom(name, killTarget) {
  if (!rooms.has(name)) rooms.set(name, { name, players: new Map(), killTarget, ended: false, restartTimer: null });
  return rooms.get(name);
}
const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
function broadcast(room, msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) if (p.id !== exceptId && p.ws.readyState === 1) p.ws.send(data);
}
const publicInfo = p => ({ id: p.id, name: p.name, color: p.color, loadout: p.loadout, shield: p.shield, kills: p.kills, deaths: p.deaths });
const scores = room => [...room.players.values()].map(p => ({ id: p.id, kills: p.kills, deaths: p.deaths }));
const clean = (s, n) => String(s || '').replace(/[<>&"'`]/g, '').slice(0, n);

function endMatch(room, winner) {
  room.ended = true;
  broadcast(room, { t: 'end', winner: winner.id, scores: scores(room), restartIn: RESTART_DELAY });
  room.restartTimer = setTimeout(() => {
    room.ended = false;
    for (const p of room.players.values()) { p.kills = 0; p.deaths = 0; }
    broadcast(room, { t: 'restart', scores: scores(room) });
  }, RESTART_DELAY);
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, maxPayload: MAX_MSG });
wss.on('connection', ws => {
  let me = null, room = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch (_) { return; }
    if (!m || typeof m.t !== 'string') return;

    if (!me) {
      if (m.t !== 'hello') return;
      const roomName = clean(m.room, 20) || 'room1';
      room = getRoom(roomName, Math.max(1, Math.min(50, m.killTarget | 0 || 15)));
      if (room.players.size >= MAX_PLAYERS) { send(ws, { t: 'error', msg: 'このルームは満員です（最大8人）' }); ws.close(); return; }
      const used = new Set([...room.players.values()].map(p => p.color));
      me = {
        id: nextId++, ws, name: clean(m.name, 10) || 'プレイヤー',
        color: COLORS.find(c => !used.has(c)) || COLORS[0],
        loadout: Array.isArray(m.loadout) ? m.loadout.slice(0, 2) : [], shield: clean(m.shield, 10) || 'none',
        kills: 0, deaths: 0,
      };
      room.players.set(me.id, me);
      send(ws, { t: 'welcome', id: me.id, color: me.color, room: room.name, killTarget: room.killTarget, ended: room.ended,
        players: [...room.players.values()].filter(p => p !== me).map(publicInfo) });
      broadcast(room, { t: 'join', player: publicInfo(me) }, me.id);
      console.log(`[${room.name}] ${me.name} が参加（${room.players.size}人）`);
      return;
    }

    switch (m.t) {
      // 全員へ中継するもの（送り主の id を付ける）
      case 'state': case 'fire': case 'swing': case 'skill': case 'wave': case 'fx':
        m.id = me.id;
        broadcast(room, m, me.id);
        break;
      // 特定の相手へ届けるもの
      case 'hit': case 'parried': {
        const target = room.players.get(m.to);
        if (target) { m.from = me.id; send(target.ws, m); }
        break;
      }
      // やられた報告：サーバーがキル数を数える
      case 'died': {
        if (room.ended) break;
        me.deaths++;
        const killer = room.players.get(m.by);
        if (killer && killer !== me) killer.kills++;
        broadcast(room, { t: 'kill', victim: me.id, killer: killer ? killer.id : null, how: clean(m.how, 4), weapon: clean(m.weapon, 16), scores: scores(room) });
        if (killer && killer.kills >= room.killTarget) endMatch(room, killer);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!me) return;
    room.players.delete(me.id);
    broadcast(room, { t: 'leave', id: me.id });
    console.log(`[${room.name}] ${me.name} が退出（${room.players.size}人）`);
    if (room.players.size === 0) { clearTimeout(room.restartTimer); rooms.delete(room.name); }
  });
});

// 応答のない接続を片付ける
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 10000);

server.listen(PORT, () => {
  console.log(`Blade & Bullet Arena サーバー起動： http://localhost:${PORT}`);
  console.log('同じネットワークの人は、このPCのIPアドレスで開けます（例： http://192.168.0.10:' + PORT + '）');
});
