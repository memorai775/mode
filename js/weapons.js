// 武器データと性能計算。描画に依存しないので、将来の対戦サーバーでもそのまま使える。
(function (root) {
'use strict';

const WEAPONS = {
  pistol:     { kind: 'gun', name: 'ハンドガン', desc: '扱いやすい万能拳銃。素早く構えられる。',
                dmg: 24, rate: 0.2, mag: 12, reload: 1.0, spread: 0.022, aimSpread: 0.008, pellets: 1, speed: 140, range: 70, auto: false, move: 1.05, zoom: 1.3, recoil: 0.6 },
  rifle:      { kind: 'gun', name: 'アサルトライフル', desc: '押しっぱなしで連射できる。中距離に強い。',
                dmg: 15, rate: 0.095, mag: 30, reload: 1.8, spread: 0.035, aimSpread: 0.012, pellets: 1, speed: 150, range: 80, auto: true, move: 0.95, zoom: 1.5, recoil: 0.35 },
  shotgun:    { kind: 'gun', name: 'ショットガン', desc: '散弾を一度に8発。近距離なら一撃に近い。',
                dmg: 11, rate: 0.75, mag: 6, reload: 2.2, spread: 0.08, aimSpread: 0.06, pellets: 8, speed: 110, range: 26, auto: false, move: 1.0, zoom: 1.2, recoil: 1.2 },
  sniper:     { kind: 'gun', name: 'スナイパー', desc: '構えれば遠くまで正確。頭に当てれば一撃。',
                dmg: 80, rate: 1.2, mag: 5, reload: 2.4, spread: 0.06, aimSpread: 0.0015, pellets: 1, speed: 320, range: 160, auto: false, move: 0.88, zoom: 3.5, recoil: 1.5, headMul: 2 },
  longsword:  { kind: 'melee', name: 'ロングソード', desc: '攻撃と防御のバランスがよい直剣。',
                dmg: 42, swing: 0.55, reach: 2.4, arc: 80, move: 1.0, guard: 0.7, lunge: 4 },
  katana:     { kind: 'melee', name: '刀', desc: '速い斬撃と大きな踏み込み。',
                dmg: 32, swing: 0.38, reach: 2.2, arc: 70, move: 1.1, guard: 0.55, lunge: 6 },
  greatsword: { kind: 'melee', name: '大剣', desc: '遅いが重い一撃。広い範囲をなぎ払い、ガードも固い。',
                dmg: 72, swing: 0.95, reach: 2.9, arc: 110, move: 0.85, guard: 0.85, lunge: 3 },
  dagger:     { kind: 'melee', name: 'ダガー', desc: '最速の連撃と機動力。間合いは短い。',
                dmg: 24, swing: 0.24, reach: 1.7, arc: 60, move: 1.2, guard: 0.35, lunge: 7 },
};

// mul: 掛け算、add: 足し算、set: 上書き
const PARTS = {
  gun: [
    { key: 'barrel', label: '銃身', options: [
      { id: 'short', name: 'ショート', mul: { dmg: 0.9, spread: 1.3, aimSpread: 1.3, move: 1.05, speed: 0.9, range: 0.85 } },
      { id: 'std',   name: 'スタンダード' },
      { id: 'long',  name: 'ロング', mul: { dmg: 1.1, spread: 0.85, aimSpread: 0.7, move: 0.95, speed: 1.25, range: 1.2 } },
    ] },
    { key: 'mag', label: 'マガジン', options: [
      { id: 'quick', name: 'クイック', mul: { mag: 0.7, reload: 0.6 } },
      { id: 'std',   name: 'スタンダード' },
      { id: 'ext',   name: '拡張', mul: { mag: 1.5, reload: 1.3, move: 0.97 } },
    ] },
    { key: 'sight', label: 'サイト', options: [
      { id: 'iron',  name: 'アイアン', mul: { zoom: 0.85 }, add: { move: 0.02 } },
      { id: 'dot',   name: 'ドット', mul: { aimSpread: 0.85 } },
      { id: 'scope', name: 'スコープ', set: { zoom: 3.5 }, mul: { aimSpread: 0.6, move: 0.97 } },
    ] },
  ],
  melee: [
    { key: 'blade', label: '刃渡り', options: [
      { id: 'short', name: 'ショート', add: { reach: -0.4 }, mul: { swing: 0.85 } },
      { id: 'std',   name: 'スタンダード' },
      { id: 'long',  name: 'ロング', add: { reach: 0.5 }, mul: { swing: 1.15 } },
    ] },
    { key: 'weight', label: '重さ', options: [
      { id: 'light', name: '軽量', mul: { dmg: 0.8, swing: 0.8, move: 1.05 } },
      { id: 'std',   name: 'スタンダード' },
      { id: 'heavy', name: '重量', mul: { dmg: 1.3, swing: 1.2, move: 0.95 }, add: { guard: 0.1 } },
    ] },
    { key: 'hilt', label: '鍔と柄', options: [
      { id: 'std',   name: 'スタンダード' },
      { id: 'wide',  name: '幅広の鍔', add: { guard: 0.15 } },
      { id: 'long',  name: '長い柄', add: { reach: 0.25 }, mul: { swing: 1.05 } },
    ] },
  ],
};

const COLORS = ['#2f80ed', '#e5484d', '#f5a524', '#2fa36b', '#8e4ec6', '#2b2f38'];
const SENS = { min: 0.2, max: 3, step: 0.05 };

function defaultParts(type) {
  const kind = WEAPONS[type].kind;
  const parts = {};
  for (const p of PARTS[kind]) parts[p.key] = 'std';
  if (kind === 'gun') parts.sight = type === 'sniper' ? 'scope' : 'dot';
  return parts;
}

function makeConfig(type, color) {
  return { type, parts: defaultParts(type), color: color || COLORS[0], sens: 1 };
}

function defaultLoadout() {
  return [makeConfig('rifle', COLORS[0]), makeConfig('katana', COLORS[1])];
}

// 設定から最終的な性能を計算する
function buildStats(cfg) {
  const base = WEAPONS[cfg.type];
  const s = Object.assign({}, base, { type: cfg.type, color: cfg.color, parts: Object.assign({}, cfg.parts), sens: cfg.sens || 1 });
  for (const group of PARTS[base.kind]) {
    const opt = group.options.find(o => o.id === cfg.parts[group.key]) || group.options[1];
    for (const k in opt.set || {}) s[k] = Math.max(s[k], opt.set[k]);
    for (const k in opt.mul || {}) s[k] *= opt.mul[k];
    for (const k in opt.add || {}) s[k] += opt.add[k];
  }
  if (s.kind === 'gun') s.mag = Math.max(1, Math.round(s.mag));
  if (s.kind === 'melee') s.guard = Math.min(0.95, s.guard);
  return s;
}

// カスタマイズ画面のステータスバー（0〜1）
const clamp01 = v => Math.max(0.03, Math.min(1, v));
function statBars(s) {
  if (s.kind === 'gun') return [
    ['威力', clamp01(s.dmg * s.pellets / 90)],
    ['連射', clamp01(1 - s.rate / 1.4)],
    ['精度', clamp01(1 - s.aimSpread / 0.07)],
    ['装弾数', clamp01(s.mag / 45)],
    ['機動力', clamp01((s.move - 0.75) / 0.5)],
  ];
  return [
    ['威力', clamp01(s.dmg / 95)],
    ['攻撃速度', clamp01(1 - s.swing / 1.25)],
    ['リーチ', clamp01(s.reach / 3.6)],
    ['ガード', clamp01(s.guard)],
    ['機動力', clamp01((s.move - 0.75) / 0.5)],
  ];
}

function randomConfig(kind, rnd) {
  rnd = rnd || Math.random;
  const types = Object.keys(WEAPONS).filter(t => !kind || WEAPONS[t].kind === kind);
  const type = types[Math.floor(rnd() * types.length)];
  const cfg = makeConfig(type, COLORS[Math.floor(rnd() * COLORS.length)]);
  for (const g of PARTS[WEAPONS[type].kind]) if (rnd() < 0.4) cfg.parts[g.key] = g.options[Math.floor(rnd() * 3)].id;
  return cfg;
}

const api = { WEAPONS, PARTS, COLORS, SENS, defaultParts, makeConfig, defaultLoadout, buildStats, statBars, randomConfig };
root.DA = Object.assign(root.DA || {}, api);
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
