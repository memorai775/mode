// マップの形と当たり判定。描画（THREE）に依存しないので、ブラウザと対戦サーバーの両方で使う。
(function (root) {
'use strict';

const ARENA = 56;       // 中心から外壁までの距離（112m 四方）
const STEP = 0.45;      // 歩いて上れる段差の高さ
const RAMP_CLIMB = 0.6; // 坂に乗れる高さの余裕

// ---------- マップの形 ----------
// 練習場：プレイヤーは (0, 42) から -Z 方向を向く。床に距離の線を引く
const RANGE_START = { x: 0, z: 42 };
const RANGE_MARKS = [5, 10, 15, 20, 30, 50];

// variant: 'standard'（ボット戦）／ 'pvp'（オンライン対戦。遮蔽物を増やした版）／ 'range'（練習場）
function buildMap(variant) {
  if (variant === 'range') return buildRange();
  const boxes = [];  // {x,z,w,d,h,color}
  const ramps = [];  // {x,z,axis,len,wid,h0,h1,color}  axis 方向に長さ len。座標が小さい側の高さ h0、大きい側 h1
  const addBox = (x, z, w, d, h, color) => boxes.push({ x, z, w, d, h, color });
  const addRamp = (x, z, axis, len, wid, h0, h1, color) => ramps.push({ x, z, axis, len, wid, h0, h1, color });
  // 階段：(x,z) を下端として、axis 方向に dir（+1/-1）へ from の高さから to の高さまで上る
  function addStairs(x, z, axis, dir, from, to, wid, depth, color) {
    const n = Math.ceil((to - from) / 0.38), rise = (to - from) / n;
    for (let i = 1; i <= n; i++) {
      const off = (i - 0.5) * depth * dir;
      addBox(axis === 'x' ? x + off : x, axis === 'z' ? z + off : z, axis === 'x' ? depth : wid, axis === 'z' ? depth : wid, from + rise * i, color);
    }
  }
  const C = { wall: 0x8f8f89, plaza: 0x76746c, tower: 0x5a5d5b, base: 0x6b6a63, ramp: 0x84837b, ridge: 0x857f6c,
              rust: 0x7f5640, olive: 0x59664f, steel: 0x6c7480, sand: 0x958f7e, dark: 0x4d504f };

  // 外壁
  addBox(0, -ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  addBox(0, ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  addBox(-ARENA, 0, 2, ARENA * 2, 8, C.wall);
  addBox(ARENA, 0, 2, ARENA * 2, 8, C.wall);

  // 中央の広場（高さ2.4）と四方の坂
  const PH = 2.4;
  addBox(0, 0, 16, 16, PH, C.plaza);
  addRamp(0, -12.5, 'z', 9, 4, 0, PH, C.ramp);
  addRamp(0, 12.5, 'z', 9, 4, PH, 0, C.ramp);
  addRamp(-12.5, 0, 'x', 9, 4, 0, PH, C.ramp);
  addRamp(12.5, 0, 'x', 9, 4, PH, 0, C.ramp);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(sx * 6, sz * 6, 1.6, 1.6, PH + 1.1, C.dark); // 広場の遮蔽物

  // 中央の塔（高さ5.4）と、広場から上る階段2本
  const TH = 5.4;
  addBox(0, 0, 5, 5, TH, C.tower);
  addStairs(7.6, -1.4, 'x', -1, PH, TH, 2, 0.65, C.tower);
  addStairs(-7.6, 1.4, 'x', 1, PH, TH, 2, 0.65, C.tower);
  for (const sx of [-1, 1]) addBox(sx * 2.2, sx * 2.2, 0.6, 0.6, TH + 1.1, C.dark); // 塔の上の胸壁

  // 四隅の高台（高さ4.2）、中央向きの長い坂と胸壁
  const BH = 4.2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const bx = sx * 40, bz = sz * 40;
    addBox(bx, bz, 12, 12, BH, C.base);
    addRamp(bx - sx * 13, bz - sz * 3, 'x', 14, 4, sx > 0 ? 0 : BH, sx > 0 ? BH : 0, C.ramp);
    addBox(bx, bz - sz * 5.7, 10, 0.6, BH + 1.1, C.dark);
    addBox(bx - sx * 5.7, bz + sz * 2.5, 0.6, 5, BH + 1.1, C.dark);
  }

  // 広場を囲む4本の尾根（坂→平ら→坂、高さ1.8）
  const RH = 1.8;
  for (const s of [-1, 1]) {
    addRamp(-11, s * 26, 'x', 6, 5, 0, RH, C.ridge);
    addBox(0, s * 26, 16, 5, RH, C.ridge);
    addRamp(11, s * 26, 'x', 6, 5, RH, 0, C.ridge);
    addRamp(s * 26, -11, 'z', 6, 5, 0, RH, C.ridge);
    addBox(s * 26, 0, 5, 16, RH, C.ridge);
    addRamp(s * 26, 11, 'z', 6, 5, RH, 0, C.ridge);
  }

  // コンテナ（左右対称）
  for (const s of [-1, 1]) {
    addBox(s * 16, -42, 2.6, 6.5, 2.6, C.rust);
    addBox(s * 16, 42, 2.6, 6.5, 2.6, C.olive);
    addBox(-42, s * 16, 6.5, 2.6, 2.6, C.steel);
    addBox(42, s * 16, 6.5, 2.6, 2.6, C.rust);
    addBox(s * 40, 0, 2.6, 6.5, 5.2, C.olive); // 2段積み
    addBox(0, s * 40, 6.5, 2.6, 5.2, C.steel);
    addBox(s * 16, s * 14, 6.5, 2.6, 2.6, C.sand);
    addBox(-s * 16, s * 14, 2.6, 6.5, 2.6, C.sand);
  }

  // 対戦用：開けた場所に遮蔽物を足す（前後左右に対称で、どちらの陣地にも同じだけある）
  if (variant === 'pvp') {
    const K = { half: 0x8a877d, wall: 0x67696a, crate: 0x7a6a52 };
    const COVER = [
      // [x, z, 幅, 奥行き, 高さ, 色]   高さ1.3 = 腰の高さ（体は隠れ、上から撃てる）、2.4 = 体ごと隠れる壁
      [22, 20, 3, 0.7, 1.3, K.half], [30, 26, 0.7, 3, 1.3, K.half],   // 尾根と高台のあいだ
      [6, 20, 2.4, 0.7, 1.3, K.half], [20, 6, 0.7, 2.4, 1.3, K.half],   // 広場の坂の前
      [10, 32, 4, 0.8, 2.4, K.wall], [34, 10, 0.8, 4, 2.4, K.wall],     // 長い射線を切る壁
      [48, 28, 3, 3, 1.6, K.crate], [28, 48, 3, 3, 1.6, K.crate],       // 外周の箱
      [14, 50, 2, 2, 2.4, K.wall], [50, 14, 2, 2, 2.4, K.wall],         // 外周の柱
      [36, 20, 2.5, 2.5, 1.2, K.crate], [36.8, 20.8, 1.5, 1.5, 2.4, K.crate], // 積み箱
      [16, 34, 2.5, 2.5, 1.2, K.crate], [16.8, 34.8, 1.5, 1.5, 2.4, K.crate],
    ];
    for (const [x, z, w, d, h, c] of COVER) for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(sx * x, sz * z, w, d, h, c);
  }
  return { ARENA, boxes, ramps, variant: variant || 'standard' };
}

function buildRange() {
  const boxes = [], ramps = [];
  const addBox = (x, z, w, d, h, color) => boxes.push({ x, z, w, d, h, color });
  addBox(0, -ARENA, ARENA * 2 + 2, 2, 8, 0x8f8f89);
  addBox(0, ARENA, ARENA * 2 + 2, 2, 8, 0x8f8f89);
  addBox(-ARENA, 0, 2, ARENA * 2, 8, 0x8f8f89);
  addBox(ARENA, 0, 2, ARENA * 2, 8, 0x8f8f89);
  // 床の距離の線（ごく薄い板なので歩いても引っかからない）
  for (const d of RANGE_MARKS) addBox(0, RANGE_START.z - d, 40, 0.12, 0.02, d % 10 === 0 ? 0xd4a23c : 0xb9b5aa);
  // 撃つ位置の台と、横の遮蔽物（隠れて撃つ練習用）
  addBox(0, RANGE_START.z + 3, 10, 2, 0.3, 0x6b6a63);
  addBox(-8, RANGE_START.z - 2, 2.5, 0.7, 1.3, 0x8a877d);
  addBox(8, RANGE_START.z - 2, 2.5, 0.7, 1.3, 0x8a877d);
  addBox(-22, 20, 2, 6, 2.4, 0x67696a);
  addBox(22, 20, 2, 6, 2.4, 0x67696a);
  return { ARENA, boxes, ramps, variant: 'range' };
}

// ---------- 当たり判定 ----------
function createCollision(map) {
  const colliders = map.boxes.map(b => ({ minX: b.x - b.w / 2, maxX: b.x + b.w / 2, minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2, top: b.h }));
  const ramps = map.ramps.map(r => {
    const hx = r.axis === 'x' ? r.len / 2 : r.wid / 2, hz = r.axis === 'x' ? r.wid / 2 : r.len / 2;
    return { minX: r.x - hx, maxX: r.x + hx, minZ: r.z - hz, maxZ: r.z + hz, axis: r.axis, h0: r.h0, h1: r.h1, top: Math.max(r.h0, r.h1) };
  });

  function rampHeight(r, x, z) {
    const t = r.axis === 'x' ? (x - r.minX) / (r.maxX - r.minX) : (z - r.minZ) / (r.maxZ - r.minZ);
    return r.h0 + (r.h1 - r.h0) * Math.max(0, Math.min(1, t));
  }
  function clearAt(x, z, r) {
    for (const c of colliders) if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return false;
    for (const c of ramps) if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return false;
    return true;
  }
  function surfaceAt(x, z) {
    let g = 0;
    for (const c of colliders) if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) g = Math.max(g, c.top);
    for (const c of ramps) if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) g = Math.max(g, rampHeight(c, x, z));
    return g;
  }

  function pushCircle(pos, r, c) {
    const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
    const dx = pos.x - cx, dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      pos.x += (dx / d) * (r - d); pos.z += (dz / d) * (r - d);
    } else {
      const o = [[pos.x - c.minX + r, -1, 0], [c.maxX - pos.x + r, 1, 0], [pos.z - c.minZ + r, 0, -1], [c.maxZ - pos.z + r, 0, 1]].sort((a, b) => a[0] - b[0])[0];
      pos.x += o[1] * o[0]; pos.z += o[2] * o[0];
    }
  }
  // 円柱（ファイター）を障害物から押し出す。低い段差は押し出さずに上らせる
  function pushOut(pos, r, feetY) {
    for (const c of colliders) if (c.top - feetY > STEP) pushCircle(pos, r, c);
    for (const c of ramps) {
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX)), cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      if (rampHeight(c, cx, cz) - feetY > RAMP_CLIMB) pushCircle(pos, r, c); // 坂の側面
    }
  }
  function groundAt(x, z, r, feetY) {
    let g = 0;
    for (const c of colliders)
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ && feetY >= c.top - STEP) g = Math.max(g, c.top);
    for (const c of ramps)
      if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
        const h = rampHeight(c, x, z);
        if (feetY >= h - RAMP_CLIMB) g = Math.max(g, h);
      }
    return g;
  }

  // 線分と箱（y は 0〜top）の交差範囲 [t0,t1]
  function slab(ax, ay, az, dx, dy, dz, c, tMax) {
    let t0 = 0, t1 = tMax;
    const axes = [[ax, dx, c.minX, c.maxX], [ay, dy, 0, c.top], [az, dz, c.minZ, c.maxZ]];
    for (let i = 0; i < 3; i++) {
      const o = axes[i][0], d = axes[i][1], mn = axes[i][2], mx = axes[i][3];
      if (Math.abs(d) < 1e-9) { if (o < mn || o > mx) return null; continue; }
      let ta = (mn - o) / d, tb = (mx - o) / d;
      if (ta > tb) { const t = ta; ta = tb; tb = t; }
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    return [t0, t1];
  }
  // 線分 a→b が最初に箱・坂・床にぶつかる割合 t（0〜1）。なければ null
  function segHit(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    let best = null;
    if (by < 0 && ay >= 0) best = ay / (ay - by);
    for (const c of colliders) {
      const s = slab(ax, ay, az, dx, dy, dz, c, best == null ? 1 : best);
      if (s) best = s[0];
    }
    const len = Math.hypot(dx, dy, dz);
    for (const c of ramps) {
      const s = slab(ax, ay, az, dx, dy, dz, c, best == null ? 1 : best);
      if (!s) continue;
      const n = Math.max(2, Math.ceil((s[1] - s[0]) * len / 0.25));
      for (let i = 0; i <= n; i++) {
        const t = s[0] + (s[1] - s[0]) * (i / n);
        if (ay + dy * t < rampHeight(c, ax + dx * t, az + dz * t)) { best = t; break; }
      }
    }
    return best;
  }

  return { ARENA: map.ARENA, colliders, ramps, rampHeight, clearAt, surfaceAt, pushOut, groundAt, segHit };
}

// 線分 a→b と、立っているファイター（円柱）の当たり。当たれば割合 t（0〜1）、外れれば null
function segCylinder(ax, ay, az, bx, by, bz, px, py, pz, radius, height) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + dx * t - px, cz = az + dz * t - pz;
  if (cx * cx + cz * cz > radius * radius) return null;
  const y = ay + dy * t;
  if (y < py || y > py + height) return null;
  return t;
}

// 出現地点：外周の2つの輪の上。チーム戦では x<0 がチーム0、x>0 がチーム1
function spawnPoints(col, rand) {
  rand = rand || Math.random;
  const pts = [];
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2, r = a % 2 ? 47 : 33;
    let x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    for (let k = 0; k < 40 && !col.clearAt(x, z, 2.5); k++) { x = Math.cos(ang) * r + (rand() - 0.5) * 8; z = Math.sin(ang) * r + (rand() - 0.5) * 8; }
    if (col.clearAt(x, z, 2.5)) pts.push({ x, y: 0, z });
  }
  return pts;
}

const api = { ARENA, STEP, RANGE_START, RANGE_MARKS, buildMap, createCollision, segCylinder, spawnPoints };
root.DA = Object.assign(root.DA || {}, api);
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
