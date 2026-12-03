// Blade & Bullet Arena のオンライン対戦サーバー
// - ゲームのページ（index.html と js/）を配信する
// - ルームごとに対戦を管理する（個人戦／チーム戦、最大8人）
// - 当たり判定・ダメージ・HP・やられた判定はすべてサーバーで行う（ズル対策）
//   ブラウザからは「動いた・撃った・振った・スキルを使った」だけを受け取り、
//   弾の飛行や斬撃の当たりはサーバーが計算する。撃った人の通信の遅れは巻き戻しで補正する。
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const W = require('../js/weapons.js');
const M = require('../js/map.js');
const R = require('../js/rules.js');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.join(__dirname, '..');
const MAX_PLAYERS = 8;
const MAX_MSG = 8 * 1024;
const RESTART_DELAY = 10000;
const TICK = 1000 / 30;
const RESPAWN_MS = 3000;
const SPAWN_INVULN_MS = 1200;
const RADIUS = 0.42, HEIGHT = 1.85, EYE = 1.6, MAX_HP = 100;
const SWING_HIT = 0.4, PARRY_WINDOW = 0.22;
const COLORS = ['#5a8fc8', '#b8504a', '#c69a3e', '#6f9a5e', '#8a78ae', '#c47a3c', '#a8607a', '#4f8f86'];
const TEAM_COLORS = ['#4f86c6', '#c0504a'];

// マップ：アリーナ（オンラインは遮蔽物の多い版）か市街地。ルームを作った人が選ぶ
const MAPS = { arena: M.buildMap('pvp'), town: M.buildMap('town'), office: M.buildMap('office'), front: M.buildMap('front') };
const COLS = { arena: M.createCollision(MAPS.arena), town: M.createCollision(MAPS.town), office: M.createCollision(MAPS.office), front: M.createCollision(MAPS.front) };
// 開発中のテスト用：1 にすると瞬間移動の検査を止める（本番では使わない）
const DEV_TELEPORT = process.env.DEV_TELEPORT === '1';
const now = () => Date.now();

// ---------- ページの配信（index.html と js/ の中だけ） ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/healthz') { res.writeHead(200); res.end('ok'); return; }
  if (url === '/') url = '/index.html';
  const ok = url === '/index.html' || /^\/js\/[a-z]+\.js$/.test(url); // js/rules.js も含む
  if (!ok) { res.writeHead(404); res.end('not found'); return; }
  fs.readFile(path.join(ROOT, url), (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(url)], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- 入力の検査 ----------
const clean = (s, n) => String(s == null ? '' : s).replace(/[<>&"'`]/g, '').slice(0, n);
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
function safeLoadout(lo) {
  const def = W.defaultLoadout();
  return [0, 1].map(i => {
    const c = Array.isArray(lo) ? lo[i] : null;
    if (!c || !W.WEAPONS[c.type]) return def[i];
    const cfg = W.makeConfig(c.type, /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : W.COLORS[0]);
    for (const g of W.PARTS[W.WEAPONS[c.type].kind]) {
      const v = c.parts && c.parts[g.key];
      if (g.options.some(o => o.id === v)) cfg.parts[g.key] = v;
    }
    return cfg;
  });
}

// ---------- ルーム ----------
const rooms = new Map();
let nextId = 1;
function getRoom(name, opts) {
  if (!rooms.has(name)) {
    const map = COLS[opts.map] ? opts.map : 'arena';
    const mode = opts.mode === 'point' ? 'point' : 'dm';
    const pointTarget = Math.max(1, Math.min(10, opts.pointTarget | 0 || 5));
    rooms.set(name, { name, map, col: COLS[map], players: new Map(), killTarget: Math.max(1, Math.min(50, opts.killTarget | 0 || 15)),
      teams: !!opts.teams || mode === 'point', mode, pointTarget, pg: mode === 'point' ? R.createPointGame(MAPS[map].points, pointTarget) : null, pgSentAt: 0,
      ended: false, restartTimer: null, projectiles: [], strikes: [] });
  }
  return rooms.get(name);
}
const send = (p, msg) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
function broadcast(room, msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) if (p.id !== exceptId && p.ws.readyState === 1) p.ws.send(data);
}
const publicInfo = p => ({ id: p.id, name: p.name, color: p.color, team: p.team, loadout: p.loadout, shield: p.shieldType, kills: p.kills, deaths: p.deaths });
const scores = room => [...room.players.values()].map(p => ({ id: p.id, kills: p.kills, deaths: p.deaths }));
const teamScore = (room, t) => [...room.players.values()].filter(p => p.team === t).reduce((s, p) => s + p.kills, 0);
const isAlly = (room, a, b) => room.teams && a !== b && a.team === b.team;

// 位置の履歴（撃った人に見えていた時点へ巻き戻すため）
function record(p) {
  p.hist.push({ t: now(), x: p.pos.x, y: p.pos.y, z: p.pos.z, alive: p.alive });
  while (p.hist.length > 40) p.hist.shift();
}
function posAt(p, t) {
  const h = p.hist;
  if (!h.length) return p.pos;
  if (t >= h[h.length - 1].t) return h[h.length - 1];
  for (let i = h.length - 1; i > 0; i--) {
    const a = h[i - 1], b = h[i];
    if (t >= a.t) { const k = (t - a.t) / Math.max(1, b.t - a.t); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k }; }
  }
  return h[0];
}
// 撃った人の画面で相手が見えていた時刻（片道の遅れ＋表示の遅れ。最大0.3秒）
const rewindOf = p => Math.min(300, p.rtt / 2 + 50);

// ---------- ダメージ ----------
function guardReduce(v, kind) {
  const w = v.weapons[v.slot], s = v.shield;
  if (kind === 'bullet') return s ? s.bullet : (w.kind === 'melee' ? w.guard * 0.75 : 0);
  if (w.kind === 'melee') return Math.min(0.95, w.guard + (s ? s.add : 0));
  return s ? s.guard : 0;
}
function applyDamage(room, v, a, amount, kind, opts = {}) {
  const t = now();
  if (!v.alive || t < v.invulnUntil || v === a || isAlly(room, v, a)) return 'none';
  let blocked = false;
  const dx = a.pos.x - v.pos.x, dz = a.pos.z - v.pos.z, dl = Math.max(0.01, Math.hypot(dx, dz));
  if (v.guard) {
    const facing = (dx * -Math.sin(v.yaw) + dz * -Math.cos(v.yaw)) / dl;
    if (facing > (v.shield ? v.shield.arc : 0.4)) {
      const win = (v.shield ? v.shield.parry : PARRY_WINDOW) * 1000 + 80; // 通信の揺らぎ分の余裕
      if (kind === 'melee' && t - v.guardStart < win) { // パリィ：ダメージなし、攻撃した側がよろめく
        a.staggerUntil = t + 900; a.dashUntil = 0;
        send(a, { t: 'parried' });
        send(v, { t: 'hp', hp: Math.ceil(v.hp), by: a.id, dmg: 0, kind, parried: 1 });
        broadcast(room, { t: 'fx', id: v.id, k: 'parry' }, v.id);
        return 'parry';
      }
      amount *= 1 - guardReduce(v, kind);
      blocked = true;
      broadcast(room, { t: 'fx', id: v.id, k: 'block' }, v.id);
    }
  }
  amount = Math.round(amount);
  v.hp -= amount;
  v.lastHitAt = t;
  let kb = null;
  if (kind === 'melee') {
    const f = (opts.dash ? 6 : 3 + amount / 15) * (blocked ? 0.5 : 1);
    kb = [(-dx / dl) * f, (-dz / dl) * f];
  }
  send(v, { t: 'hp', hp: Math.max(0, Math.ceil(v.hp)), by: a.id, dmg: amount, kind, head: opts.head ? 1 : 0, blocked: blocked ? 1 : 0, kb });
  send(a, { t: 'hitmark', head: opts.head ? 1 : 0, blocked: blocked ? 1 : 0, dmg: amount });
  if (v.hp <= 0) killPlayer(room, v, a, kind === 'melee' ? '⚔' : kind === 'wave' ? '〜' : opts.head ? '◎' : '▸', opts.weapon);
  return 'hit';
}
function killPlayer(room, v, a, how, weaponName) {
  v.alive = false; v.hp = 0; v.deadAt = now(); v.deaths++;
  if (a && a !== v) a.kills++;
  broadcast(room, { t: 'kill', victim: v.id, killer: a ? a.id : null, how, weapon: weaponName || '', scores: scores(room) });
  if (room.ended || !a || room.mode === 'point') return; // 拠点確保は拠点で決着する
  const done = room.teams ? teamScore(room, a.team) >= room.killTarget : a.kills >= room.killTarget;
  if (done) endMatch(room, a);
}
function endMatch(room, winner) {
  room.ended = true;
  room.projectiles.length = 0; room.strikes.length = 0;
  broadcast(room, { t: 'end', winner: winner.id, team: winner.team, scores: scores(room), restartIn: RESTART_DELAY, pg: room.pg ? R.pointSnapshot(room.pg) : null });
  room.restartTimer = setTimeout(() => {
    room.ended = false;
    for (const p of room.players.values()) { p.kills = 0; p.deaths = 0; p.hp = MAX_HP; p.alive = false; p.deadAt = 0; }
    if (room.mode === 'point') room.pg = R.createPointGame(MAPS[room.map].points, room.pointTarget);
    broadcast(room, { t: 'restart', scores: scores(room) });
  }, RESTART_DELAY);
}

// ---------- 攻撃の処理 ----------
function meleeStrike(room, a, s) {
  const w = a.weapons[s.slot];
  if (!a.alive || w.kind !== 'melee' || now() < a.staggerUntil) return;
  const spin = s.kind === 'spin';
  const dmg = w.dmg * (spin ? w.skills.spin.dmgMul : 1);
  const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
  const tt = now() - rewindOf(a);
  for (const v of room.players.values()) {
    if (v === a || !v.alive || isAlly(room, v, a)) continue;
    const p = posAt(v, tt);
    const dx = p.x - a.pos.x, dz = p.z - a.pos.z, dist = Math.hypot(dx, dz);
    if (dist - RADIUS > w.reach * (spin ? 1.15 : 1) + 0.3 || Math.abs(p.y - a.pos.y) > 1.6) continue; // 0.3 は通信のずれの余裕
    const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / Math.max(0.01, dist)))) * 180 / Math.PI;
    if (!spin && dist > 0.9 && ang > w.arc / 2 + 15) continue;
    if (room.col.segHit(a.pos.x, a.pos.y + 1.3, a.pos.z, p.x, p.y + 1.2, p.z) != null) continue;
    applyDamage(room, v, a, dmg, 'melee', { weapon: w.name });
  }
  if (s.kind === 'wave') spawnWave(room, a, w);
}
function spawnWave(room, a, w) {
  const S = w.skills.wave;
  const dir = { x: -Math.sin(a.yaw) * Math.cos(a.pitch), y: Math.sin(a.pitch), z: -Math.cos(a.yaw) * Math.cos(a.pitch) };
  room.projectiles.push({ owner: a, x: a.pos.x + dir.x * 0.6, y: a.pos.y + 1.25 + dir.y * 0.6, z: a.pos.z + dir.z * 0.6,
    vx: dir.x * S.speed, vy: dir.y * S.speed, vz: dir.z * S.speed, life: S.range / S.speed, dmg: w.dmg * S.dmgMul, radius: 0.9, kind: 'wave', weapon: w.name, rewind: rewindOf(a) });
}
function dashCheck(room, a) {
  const w = a.weapons[a.dashSlot];
  const tt = now() - rewindOf(a);
  for (const v of room.players.values()) {
    if (v === a || !v.alive || a.dashHits.has(v.id) || isAlly(room, v, a)) continue;
    const p = posAt(v, tt);
    if (Math.hypot(p.x - a.pos.x, p.z - a.pos.z) > 2.0 || Math.abs(p.y - a.pos.y) > 1.6) continue;
    a.dashHits.add(v.id);
    if (applyDamage(room, v, a, w.dmg * w.skills.dash.dmgMul, 'melee', { dash: true, weapon: w.name }) === 'parry') return;
  }
}

// ---------- 1 tick ごとの処理（30回/秒） ----------
setInterval(() => {
  const t = now(), dt = TICK / 1000;
  for (const room of rooms.values()) {
    if (room.ended) continue;
    // 予約された斬撃
    for (let i = room.strikes.length - 1; i >= 0; i--) {
      const s = room.strikes[i];
      if (t >= s.at) { room.strikes.splice(i, 1); if (room.players.has(s.a.id)) meleeStrike(room, s.a, s); }
    }
    // 弾・飛ぶ斬撃
    for (let i = room.projectiles.length - 1; i >= 0; i--) {
      const p = room.projectiles[i];
      const bx = p.x + p.vx * dt, by = p.y + p.vy * dt, bz = p.z + p.vz * dt;
      let tHit = room.col.segHit(p.x, p.y, p.z, bx, by, bz), target = null, tp = null;
      for (const v of room.players.values()) {
        if (v === p.owner || !v.alive || isAlly(room, v, p.owner)) continue;
        const q = posAt(v, t - p.rewind);
        const th = M.segCylinder(p.x, p.y, p.z, bx, by, bz, q.x, q.y, q.z, p.kind === 'wave' ? p.radius : RADIUS * 0.9 + 0.08, HEIGHT);
        if (th != null && (tHit == null || th < tHit)) { tHit = th; target = v; tp = q; }
      }
      if (tHit != null) {
        if (target && room.players.has(p.owner.id)) {
          const hy = p.y + (by - p.y) * tHit;
          const head = p.kind === 'bullet' && hy > tp.y + 1.5;
          applyDamage(room, target, p.owner, p.dmg * (head ? p.headMul : 1), p.kind, { head, weapon: p.weapon });
        }
        room.projectiles.splice(i, 1);
        continue;
      }
      p.x = bx; p.y = by; p.z = bz;
      p.life -= dt;
      if (p.life <= 0) room.projectiles.splice(i, 1);
    }
    // 拠点確保：サーバーが確保ゲージを計算し、1秒に5回配る
    if (room.pg) {
      const evs = R.stepPoint(room.pg, [...room.players.values()].map(p => ({ team: p.team, alive: p.alive, x: p.pos.x, y: p.pos.y, z: p.pos.z })), dt);
      if (evs.length || t - room.pgSentAt > 200) { room.pgSentAt = t; broadcast(room, { t: 'point', pg: R.pointSnapshot(room.pg), ev: evs }); }
      const win = evs.find(e => e.type === 'win');
      if (win) {
        const w = [...room.players.values()].find(p => p.team === win.team);
        if (w) endMatch(room, w);
      }
    }
    // 突進・自然回復
    for (const a of room.players.values()) {
      if (a.alive && t < a.dashUntil) dashCheck(room, a);
      if (a.alive && a.hp < MAX_HP && t - a.lastHitAt > 4000) {
        a.hp = Math.min(MAX_HP, a.hp + 12 * dt);
        if (t - a.hpSentAt > 400 || a.hp >= MAX_HP) { a.hpSentAt = t; send(a, { t: 'hp', hp: Math.ceil(a.hp) }); }
      }
    }
  }
}, TICK);

// ---------- 受信 ----------
function onState(room, me, m) {
  const t = now();
  if (!Array.isArray(m.p) || m.p.length !== 3) return;
  const np = { x: num(m.p[0]), y: num(m.p[1]), z: num(m.p[2]) };
  const lim = M.ARENA - 1 - RADIUS + 0.05;
  // 復活：やられてから3秒たっていれば認める
  if (m.a && !me.alive) {
    if (t - me.deadAt < RESPAWN_MS - 300) return;
    me.alive = true; me.hp = MAX_HP; me.invulnUntil = t + SPAWN_INVULN_MS; me.lastHitAt = 0;
    me.ammo = me.weapons.map(w => w.mag || 0); me.reloadUntil = 0; me.slot = 0; me.guard = false;
    me.skillReady = { dash: 0, spin: 0, wave: 0, leap: 0 }; me.swingFreeAt = 0; me.staggerUntil = 0; me.dashUntil = 0;
    me.pos = np; me.hist.length = 0; me.lastStateAt = t;
  }
  if (!me.alive) return;
  // 移動の検査：速すぎる移動（瞬間移動）や場外は認めず、元の位置へ戻す
  const dtS = Math.max(0.03, (t - me.lastStateAt) / 1000);
  const moved = Math.hypot(np.x - me.pos.x, np.z - me.pos.z);
  const maxMove = (t < me.dashUntil + 300 ? 48 : 16) * dtS + 1.5;
  if ((moved > maxMove && !DEV_TELEPORT) || Math.abs(np.x) > lim || Math.abs(np.z) > lim || np.y < -0.5 || np.y > 14) {
    me.strikes = (me.strikes || 0) + 1;
    send(me, { t: 'correct', p: [me.pos.x, me.pos.y, me.pos.z] });
    return;
  }
  me.pos = np; me.lastStateAt = t;
  me.yaw = num(m.y); me.pitch = Math.max(-1.6, Math.min(1.6, num(m.pi)));
  if ((m.s === 0 || m.s === 1) && m.s !== me.slot) { me.slot = m.s; me.reloadUntil = 0; } // 持ち替えるとリロードは取り消し
  const w = me.weapons[me.slot];
  const guard = !!m.g && (w.kind === 'melee' || !!me.shield);
  if (guard && !me.guard) me.guardStart = t;
  me.guard = guard;
  record(me);
  // ほかの人へは、サーバーが決めた HP と生死を付けて中継する
  m.id = me.id; m.hp = Math.ceil(me.hp); m.a = 1; m.g = guard ? 1 : 0;
  broadcast(room, m, me.id);
}

function onFire(room, me, m) {
  const t = now(), w = me.weapons[me.slot];
  if (!me.alive || w.kind !== 'gun' || !Array.isArray(m.d) || !Array.isArray(m.o) || me.guard) return;
  if (t - me.lastFire < w.rate * 1000 * 0.75) return;                                  // 連射が速すぎる（1発ごと）
  const ft = me.fireTimes;
  if (ft.length >= 5 && t - ft[ft.length - 5] < w.rate * 1000 * 5 * 0.92) return;      // 連射が速すぎる（直近の平均）
  if (me.reloadUntil && t < me.reloadUntil) return;                                     // リロード中
  if (me.reloadUntil && t >= me.reloadUntil) { me.ammo[me.slot] = w.mag; me.reloadUntil = 0; }
  if (me.ammo[me.slot] <= 0) return;                                                    // 弾切れ
  if (m.d.length !== w.pellets) return;
  const o = { x: num(m.o[0]), y: num(m.o[1]), z: num(m.o[2]) };
  if (Math.hypot(o.x - me.pos.x, o.z - me.pos.z) > 2.5 || Math.abs(o.y - (me.pos.y + EYE)) > 1.5) return; // 撃った位置が体から離れすぎ
  me.lastFire = t;
  ft.push(t); if (ft.length > 10) ft.shift();
  me.ammo[me.slot]--;
  if (me.ammo[me.slot] <= 0) me.reloadUntil = t + w.reload * 1000 * 0.85;
  const dirs = [];
  for (const d of m.d) {
    const l = Math.hypot(num(d[0]), num(d[1]), num(d[2])) || 1;
    const dir = { x: num(d[0]) / l, y: num(d[1]) / l, z: num(d[2]) / l };
    dirs.push([dir.x, dir.y, dir.z]);
    room.projectiles.push({ owner: me, x: o.x, y: o.y, z: o.z, vx: dir.x * w.speed, vy: dir.y * w.speed, vz: dir.z * w.speed,
      life: w.range / w.speed, dmg: w.dmg, headMul: w.headMul || 1.5, kind: 'bullet', weapon: w.name, rewind: rewindOf(me) });
  }
  broadcast(room, { t: 'fire', id: me.id, o: m.o, d: dirs }, me.id);
}

function onSwing(room, me, m) {
  const t = now(), w = me.weapons[me.slot];
  if (!me.alive || w.kind !== 'melee' || t < me.staggerUntil || t < me.swingFreeAt) return;
  const kind = m.k === 'spin' || m.k === 'wave' ? m.k : 'normal';
  if (kind !== 'normal') {
    if (t < me.skillReady[kind]) return; // 待ち時間中
    me.skillReady[kind] = t + w.skills[kind].cd * 1000 * 0.9;
  }
  const dur = w.swing * (kind === 'spin' ? w.skills.spin.durMul : 1);
  me.swingFreeAt = t + dur * 1000 * 0.85;
  room.strikes.push({ a: me, slot: me.slot, kind, at: t + Math.max(0, dur * SWING_HIT * 1000 - me.rtt / 2) });
  broadcast(room, { t: 'swing', id: me.id, k: kind, c: m.c | 0, dur }, me.id);
}

function onSkill(room, me, m) {
  const t = now(), w = me.weapons[me.slot];
  if (!me.alive || w.kind !== 'melee' || t < me.staggerUntil) return;
  const sk = m.sk === 'dash' || m.sk === 'leap' ? m.sk : null;
  if (!sk || t < me.skillReady[sk]) return;
  me.skillReady[sk] = t + w.skills[sk].cd * 1000 * 0.9;
  if (sk === 'dash') { me.dashUntil = t + w.skills.dash.time * 1000 + me.rtt / 2 + 100; me.dashSlot = me.slot; me.dashHits.clear(); }
  broadcast(room, { t: 'skill', id: me.id, sk }, me.id);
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
      room = getRoom(roomName, { killTarget: m.killTarget, teams: m.teams, map: m.map, mode: m.mode, pointTarget: m.pointTarget });
      if (room.players.size >= MAX_PLAYERS) { ws.send(JSON.stringify({ t: 'error', msg: 'このルームは満員です（最大8人）' })); ws.close(); return; }
      const others = [...room.players.values()];
      const used = new Set(others.map(p => p.color));
      const loadout = safeLoadout(m.loadout);
      const team = room.teams ? (others.filter(p => p.team === 0).length <= others.filter(p => p.team === 1).length ? 0 : 1) : -1;
      me = {
        id: nextId++, ws, name: clean(m.name, 10) || 'プレイヤー', team,
        color: room.teams ? TEAM_COLORS[team] : (COLORS.find(c => !used.has(c)) || COLORS[0]),
        loadout, weapons: loadout.map(W.buildStats),
        shieldType: W.SHIELDS[m.shield] ? m.shield : 'none',
        kills: 0, deaths: 0,
        hp: MAX_HP, alive: false, deadAt: 0, invulnUntil: 0, lastHitAt: 0, hpSentAt: 0,
        pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, slot: 0, guard: false, guardStart: 0, hist: [], lastStateAt: now(),
        lastFire: 0, fireTimes: [], ammo: [0, 0], reloadUntil: 0, swingFreeAt: 0, staggerUntil: 0,
        skillReady: { dash: 0, spin: 0, wave: 0, leap: 0 }, dashUntil: 0, dashSlot: 0, dashHits: new Set(),
        rtt: 100,
      };
      me.shield = me.shieldType === 'none' ? null : W.SHIELDS[me.shieldType];
      me.ammo = me.weapons.map(w => w.mag || 0);
      room.players.set(me.id, me);
      ws.send(JSON.stringify({ t: 'welcome', id: me.id, color: me.color, team: me.team, teams: room.teams, mode: room.mode, pg: room.pg ? R.pointSnapshot(room.pg) : null, map: room.map, room: room.name, killTarget: room.killTarget,
        ended: room.ended, players: others.map(publicInfo) }));
      broadcast(room, { t: 'join', player: publicInfo(me) }, me.id);
      console.log(`[${room.name}] ${me.name} が参加（${room.players.size}人${room.teams ? '・チーム' + (team ? '赤' : '青') : ''}）`);
      return;
    }

    switch (m.t) {
      case 'state': onState(room, me, m); break;
      case 'fire': onFire(room, me, m); break;
      case 'swing': onSwing(room, me, m); break;
      case 'skill': onSkill(room, me, m); break;
      case 'reload': {
        const w = me.weapons[me.slot];
        if (w.kind === 'gun' && !me.reloadUntil && me.ammo[me.slot] < w.mag) me.reloadUntil = now() + w.reload * 1000 * 0.85;
        break;
      }
      case 'wave': case 'fx': // 見た目だけの合図は中継のみ（ダメージはサーバーが別に計算する）
        broadcast(room, { t: m.t, id: me.id, k: clean(m.k, 8) }, me.id);
        break;
      case 'pong':
        if (typeof m.s === 'number') me.rtt = me.rtt * 0.7 + Math.max(0, Math.min(1000, now() - m.s)) * 0.3;
        break;
    }
  });

  ws.on('close', () => {
    if (!me) return;
    room.players.delete(me.id);
    room.projectiles = room.projectiles.filter(p => p.owner !== me);
    room.strikes = room.strikes.filter(s => s.a !== me);
    broadcast(room, { t: 'leave', id: me.id });
    console.log(`[${room.name}] ${me.name} が退出（${room.players.size}人）`);
    if (room.players.size === 0) { clearTimeout(room.restartTimer); rooms.delete(room.name); }
  });
});

// 通信の遅れを測る・応答のない接続を片付ける
setInterval(() => {
  for (const room of rooms.values()) for (const p of room.players.values()) send(p, { t: 'ping', s: now() });
}, 2000);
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
