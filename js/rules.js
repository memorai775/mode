// 拠点確保のルール。描画に依存しないので、ブラウザ（ボット戦）と対戦サーバーの両方で使う。
// マップの拠点の候補から1つが現れ、円の中に自分のチームだけがいると確保ゲージがたまる。
// 確保したチームに1ポイント。次の拠点は先に場所を知らせてから、少し待って有効になる。
(function (root) {
'use strict';

const POINT = {
  CAPTURE_TIME: 15,  // 1人で確保にかかる秒数
  NEXT_DELAY: 5,     // 次の拠点が有効になるまでの秒数
  DECAY_TIME: 30,    // 誰もいないとき、ゲージが 1 → 0 に戻る秒数
};

// 0〜n-1 から1つ選ぶ。avoid（今の拠点）は選ばない
function pickIndex(n, avoid, rand) {
  if (n <= 1) return 0;
  if (avoid < 0) return Math.min(n - 1, Math.floor(rand() * n));
  let i = Math.min(n - 2, Math.floor(rand() * (n - 1)));
  if (i >= avoid) i++;
  return i;
}

// points: [{x, y, z, r, name}]、target: 勝利ポイント
function createPointGame(points, target, rand) {
  rand = rand || Math.random;
  return { points, target: Math.max(1, target | 0), rand, scores: [0, 0], cur: pickIndex(points.length, -1, rand),
    team: -1, prog: 0, state: 'active', wait: 0, winner: -1, contested: false, counts: [0, 0] };
}

function inZone(pt, p) {
  return Math.hypot(p.x - pt.x, p.z - pt.z) <= pt.r && p.y >= pt.y - 1.0 && p.y <= pt.y + 2.5;
}

// players: [{team, alive, x, y, z}]。起きたこと（確保・勝利）を返す
function stepPoint(g, players, dt) {
  const ev = [];
  if (g.state === 'done') return ev;
  if (g.state === 'next') {
    g.wait -= dt;
    if (g.wait <= 0) { g.state = 'active'; g.wait = 0; ev.push({ type: 'active' }); }
    return ev;
  }
  const pt = g.points[g.cur];
  const n = [0, 0];
  for (const p of players) if (p.alive && (p.team === 0 || p.team === 1) && inZone(pt, p)) n[p.team]++;
  g.counts = n;
  g.contested = n[0] > 0 && n[1] > 0;
  if (g.contested) return ev;                         // 争奪中：ゲージは止まる
  const t = n[0] > 0 ? 0 : n[1] > 0 ? 1 : -1;
  if (t < 0) {                                        // 誰もいない：ゆっくり戻る
    g.prog = Math.max(0, g.prog - dt / POINT.DECAY_TIME);
    if (g.prog === 0) g.team = -1;
    return ev;
  }
  const rate = (dt / POINT.CAPTURE_TIME) * Math.min(1.5, 1 + 0.25 * (n[t] - 1)); // 人数が多いほど少し速い
  if (g.team === t || g.team === -1) { g.team = t; g.prog = Math.min(1, g.prog + rate); }
  else { g.prog -= rate; if (g.prog <= 0) { g.prog = 0; g.team = t; } } // 相手のゲージを先に0へ戻す
  if (g.team === t && g.prog >= 1) {
    g.scores[t]++;
    ev.push({ type: 'capture', team: t, name: pt.name });
    if (g.scores[t] >= g.target) { g.state = 'done'; g.winner = t; ev.push({ type: 'win', team: t }); }
    else { g.state = 'next'; g.wait = POINT.NEXT_DELAY; g.cur = pickIndex(g.points.length, g.cur, g.rand); g.team = -1; g.prog = 0; }
  }
  return ev;
}

// 通信で送る形（拠点の番号と状態だけ）
function pointSnapshot(g) {
  return { i: g.cur, team: g.team, prog: Math.round(g.prog * 1000) / 1000, state: g.state, wait: Math.round(g.wait * 10) / 10,
    scores: g.scores.slice(), contested: g.contested ? 1 : 0, target: g.target };
}

const api = { POINT, createPointGame, stepPoint, pointSnapshot, inZone };
root.DA = Object.assign(root.DA || {}, api);
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
