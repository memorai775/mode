// マップの形と当たり判定。描画（THREE）に依存しないので、ブラウザと対戦サーバーの両方で使う。
(function (root) {
'use strict';

const ARENA = 56;       // 中心から外壁までの距離（112m 四方）
const STEP = 0.45;      // 歩いて上れる段差の高さ
const RAMP_CLIMB = 0.6; // 坂に乗れる高さの余裕
const BODY = 1.8;       // 体の高さ（頭上の板にぶつかるかの判定用）

// ---------- マップの形 ----------
// 練習場：プレイヤーは (0, 42) から -Z 方向を向く。床に距離の線を引く
const RANGE_START = { x: 0, z: 42 };
const RANGE_MARKS = [5, 10, 15, 20, 30, 50];

// variant: 'standard'（ボット戦）／ 'pvp'（オンライン対戦。遮蔽物を増やした版）／ 'range'（練習場）／ 'town'（市街地）
// 箱は {x, z, w, d, h, color, y0}。y0 は箱の下の高さ（省略すると地面から）。屋根・2階の床・窓の上の壁は y0 で宙に浮かせる
function buildMap(variant) {
  if (variant === 'range') return buildRange();
  if (variant === 'town') return buildTown();
  if (variant === 'office') return buildOffice();
  if (variant === 'front') return buildFront();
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
  // 拠点確保の拠点の候補（両チームから同じ距離になるよう、中心線 x=0 の上）
  const points = [
    { name: '広場（北）', x: 0, y: 2.4, z: -5.5, r: 3.5 }, { name: '広場（南）', x: 0, y: 2.4, z: 5.5, r: 3.5 },
    { name: '塔の上', x: 0, y: 5.4, z: 0, r: 2.6 },
    { name: '北の尾根', x: 0, y: 1.8, z: -26, r: 3.5 }, { name: '南の尾根', x: 0, y: 1.8, z: 26, r: 3.5 },
    { name: '北の外周', x: 0, y: 0, z: -48, r: 4 }, { name: '南の外周', x: 0, y: 0, z: 48, r: 4 },
  ];
  return { ARENA, boxes, ramps, variant: variant || 'standard', points };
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

// ---------- 市街地：民家・2階建て・屋上に上がれる家・店。前後左右に対称 ----------
function buildTown() {
  const boxes = [], ramps = [];
  const T = 0.3; // 壁の厚さ
  const C = { wall: 0x8f8f89, road: 0x4a4b4d, line: 0xd8d4c8, walk: 0x9c988c, roof: 0x5b4a42, roof2: 0x4c5560, fence: 0x7a6a52,
              trunk: 0x5a4030, leaf: 0x5f7a4a, car1: 0x8a3a34, car2: 0x34506e, car3: 0xc9b98a, glass: 0x2b3138, plant: 0x6a6658 };
  const add = (arr, x, z, w, d, h, color, y0) => arr.push({ x, z, w, d, h, color, y0: y0 || 0 });

  // 外壁と道路（道路は中央なので1回だけ置く）
  add(boxes, 0, -ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  add(boxes, 0, ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  add(boxes, -ARENA, 0, 2, ARENA * 2, 8, C.wall);
  add(boxes, ARENA, 0, 2, ARENA * 2, 8, C.wall);
  add(boxes, 0, 0, 10, ARENA * 2 - 2, 0.02, C.road);          // 南北の大通り
  add(boxes, -27.5, 0, 45, 10, 0.02, C.road, 0.001);           // 東西の大通り（交差点は重ねない）
  add(boxes, 27.5, 0, 45, 10, 0.02, C.road, 0.001);
  for (let z = -50; z <= 50; z += 6) if (Math.abs(z) > 6) add(boxes, 0, z, 0.25, 2.6, 0.02, C.line, 0.01); // センターライン
  for (let x = -50; x <= 50; x += 6) if (Math.abs(x) > 6) add(boxes, x, 0, 2.6, 0.25, 0.02, C.line, 0.011);
  // 交差点の植え込みと記念柱
  for (const [x, z, w, d] of [[0, -4.2, 5, 0.8], [0, 4.2, 5, 0.8], [-4.2, 0, 0.8, 5], [4.2, 0, 0.8, 5]]) add(boxes, x, z, w, d, 0.9, C.plant);
  add(boxes, 0, 0, 1.4, 1.4, 4.5, 0x6b6a63);

  // ---- ここから左上（x<0, z<0）の区画。最後に前後左右へ写す ----
  const q = [];
  const wallX = (x0, x1, z, y0, h, color) => add(q, (x0 + x1) / 2, z, Math.abs(x1 - x0), T, h, color, y0);
  const wallZ = (z0, z1, x, y0, h, color) => add(q, x, (z0 + z1) / 2, T, Math.abs(z1 - z0), h, color, y0);
  // 壁を開口部（ドア・窓）を避けて並べる。ops: [{t:'door'|'win', at: 辺の中心からの位置, w}]
  function side(axis, fixed, from, to, y0, H, color, ops) {
    const cuts = ops.map(o => ({ a: (from + to) / 2 + o.at - o.w / 2, b: (from + to) / 2 + o.at + o.w / 2, t: o.t })).sort((p, r) => p.a - r.a);
    let cur = from;
    const seg = (a, b, yy, hh) => { if (b - a > 0.05) (axis === 'x' ? wallX : wallZ)(a, b, fixed, yy, hh, color); };
    for (const c of cuts) {
      seg(cur, c.a, y0, H);
      if (c.t === 'door') seg(c.a, c.b, y0 + 2.3, H - 2.3);
      else { seg(c.a, c.b, y0, 1.0); seg(c.a, c.b, y0 + 2.0, H - 2.0); }
      cur = c.b;
    }
    seg(cur, to, y0, H);
  }
  // 部屋（4辺の壁）。open: { n, s, w, e } それぞれ開口部の配列。n は -Z 側
  function room(cx, cz, w, d, y0, H, color, open) {
    side('x', cz - d / 2 + T / 2, cx - w / 2, cx + w / 2, y0, H, color, open.n || []);
    side('x', cz + d / 2 - T / 2, cx - w / 2, cx + w / 2, y0, H, color, open.s || []);
    side('z', cx - w / 2 + T / 2, cz - d / 2 + T, cz + d / 2 - T, y0, H, color, open.w || []);
    side('z', cx + w / 2 - T / 2, cz - d / 2 + T, cz + d / 2 - T, y0, H, color, open.e || []);
  }
  const D = at => ({ t: 'door', at, w: 2.2 }), Wn = at => ({ t: 'win', at, w: 1.4 });
  function stairs(x, z, axis, dir, from, to, wid, depth, color) {
    const n = Math.ceil((to - from) / 0.38), rise = (to - from) / n;
    for (let i = 1; i <= n; i++) {
      const off = (i - 0.5) * depth * dir;
      add(q, axis === 'x' ? x + off : x, axis === 'z' ? z + off : z, axis === 'x' ? depth : wid, axis === 'z' ? depth : wid, from + rise * i, color);
    }
  }

  // 1) 平屋の民家（ベージュ）
  room(-44, -44, 10, 8, 0, 2.8, 0xb9a890, { n: [Wn(-2.5), Wn(2.5)], s: [D(1.5), Wn(-3)], w: [Wn(0)], e: [Wn(0)] });
  add(q, -44, -44, 10.4, 8.4, 0.3, C.roof, 2.8);
  // 庭の塀（入口を空ける）
  add(q, -51.5, -34.5, 7, 0.25, 1.1, C.fence); add(q, -38.5, -34.5, 7, 0.25, 1.1, C.fence);

  // 2) 2階建ての建物（グレー）。中の階段で2階へ。2階の床には階段の穴をあける
  const bx = -14, bz = -44, bw = 12, bd = 9, H1 = 3.0, H2 = 2.8;
  room(bx, bz, bw, bd, 0, H1, 0x8e9aa6, { s: [D(-3), Wn(3)], w: [Wn(0)], e: [Wn(1)], n: [Wn(3)] });
  const sz0 = bz - bd / 2 + T, sw = 1.4;                          // 階段は北の壁ぞい
  stairs(bx - 4.5, sz0 + sw / 2, 'x', 1, 0, H1 + 0.3, sw, 0.62, 0x6c7480);
  const hx0 = bx - 4.5, hx1 = hx0 + 9 * 0.62 + 0.2;               // 2階の床の穴（階段の真上）
  const fx0 = bx - bw / 2 + T, fx1 = bx + bw / 2 - T, fz0 = bz - bd / 2 + T, fz1 = bz + bd / 2 - T;
  add(q, (fx0 + fx1) / 2, (sz0 + sw + fz1) / 2, fx1 - fx0, fz1 - (sz0 + sw), 0.3, 0x6b6a63, H1);   // 穴の南側
  add(q, (fx0 + hx0) / 2, sz0 + sw / 2, hx0 - fx0, sw, 0.3, 0x6b6a63, H1);                         // 穴の西側
  add(q, (hx1 + fx1) / 2, sz0 + sw / 2, fx1 - hx1, sw, 0.3, 0x6b6a63, H1);                         // 穴の東側
  room(bx, bz, bw, bd, H1 + 0.3, H2, 0x8e9aa6, { n: [Wn(-3), Wn(3)], s: [Wn(-3), Wn(3)], w: [Wn(0)], e: [Wn(0)] });
  add(q, bx, bz, bw + 0.4, bd + 0.4, 0.3, C.roof2, H1 + 0.3 + H2);

  // 3) 屋上に上がれる家（レンガ色）。北側の外階段から屋上へ、屋上には低い手すり
  const cx3 = -44, cz3 = -14, w3 = 9, d3 = 10;
  room(cx3, cz3, w3, d3, 0, 2.8, 0xa87e62, { e: [D(2)], n: [Wn(1.5)], s: [Wn(0)], w: [Wn(-2), Wn(2)] });
  add(q, cx3, cz3, w3 + 0.4, d3 + 0.4, 0.3, C.roof, 2.8);
  stairs(cx3 - 4.2, cz3 - d3 / 2 - 0.9, 'x', 1, 0, 3.1, 1.4, 0.65, 0x6b6a63);
  add(q, cx3 - w3 / 2, cz3 + 0.8, 0.25, d3 - 1.4, 0.7, 0x8a877d, 3.1);      // 屋上の手すり（西）
  add(q, cx3 + 0.3, cz3 + d3 / 2, w3 - 0.4, 0.25, 0.7, 0x8a877d, 3.1);      // 屋上の手すり（南）

  // 4) ガレージ付きの店（オリーブ）。東側に大きな入口
  room(-14, -14, 12, 8, 0, 3.0, 0x7d8a6e, { e: [{ t: 'door', at: 0, w: 4 }], s: [D(-3), Wn(2)], n: [Wn(-3), Wn(3)], w: [Wn(0)] });
  add(q, -14, -14, 12.4, 8.4, 0.3, C.roof2, 3.0);
  add(q, -16, -14, 3, 1, 1.0, 0x6c7480);                                     // 店の中のカウンター

  // 車（車体＋屋根）、木、塀
  const car = (x, z, axis, color) => {
    add(q, x, z, axis === 'x' ? 4.2 : 1.8, axis === 'x' ? 1.8 : 4.2, 1.0, color);
    add(q, x, z, axis === 'x' ? 2.2 : 1.6, axis === 'x' ? 1.6 : 2.2, 0.55, C.glass, 1.0);
  };
  car(-7, -22, 'z', C.car1); car(-22, -6.8, 'x', C.car2); car(-36, -30, 'x', C.car3); car(-28, -46, 'z', C.car1);
  const tree = (x, z) => { add(q, x, z, 0.5, 0.5, 3.0, C.trunk); add(q, x, z, 2.8, 2.8, 2.0, C.leaf, 2.4); };
  tree(-30, -20); tree(-52, -24); tree(-20, -30); tree(-50, -6);
  add(q, -28, -38, 0.3, 6, 1.1, C.fence);                                    // 路地の塀
  add(q, -38, -24, 5, 0.3, 1.1, C.fence);

  // 左上の区画を、前後左右の4か所へ写す（箱は軸にそろっているので位置を反転するだけ）
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    for (const b of q) boxes.push(Object.assign({}, b, { x: sx < 0 ? b.x : -b.x, z: sz < 0 ? b.z : -b.z }));
  const points = [
    { name: '交差点', x: 0, y: 0, z: 0, r: 4 },
    { name: '北の大通り', x: 0, y: 0, z: -20, r: 4 }, { name: '南の大通り', x: 0, y: 0, z: 20, r: 4 },
    { name: '北の端', x: 0, y: 0, z: -44, r: 4 }, { name: '南の端', x: 0, y: 0, z: 44, r: 4 },
  ];
  return { ARENA, boxes, ramps, variant: 'town', points };
}

// ---------- オフィスビル（屋内戦）：中央に3階建て＋屋上のビル ----------
// 1階ロビー・2階オフィス・3階は通路と小部屋。西と東の階段を、階ごとに反対の端へ回りながら上る
function buildOffice() {
  const boxes = [], ramps = [];
  const T = 0.3, BW = 20, BD = 15;          // 壁の厚さ、ビルの半幅（x）と半奥行き（z）
  const L = [0, 3.5, 7.0], ROOF = 10.5, WH = 3.2; // 各階の床の高さ、屋上、1階分の壁の高さ
  const C = { wall: 0x8f8f89, ext: 0xa9a49a, slab: 0x6f6c66, in1: 0xb8b2a6, part: 0x5f6b78, in3: 0x9b8f80, pillar: 0x8a877d,
              desk: 0x7a6a52, stair: 0x6b6a63, rail: 0x4d504f, roof: 0x5a5d5b, plant: 0x6a6658, leaf: 0x5f7a4a, trunk: 0x5a4030,
              car1: 0x8a3a34, car2: 0x34506e, glass: 0x2b3138, half: 0x8a877d };
  const add = (arr, x, z, w, d, h, color, y0) => arr.push({ x, z, w, d, h, color, y0: y0 || 0 });
  const A = boxes;   // 1回だけ置くもの（中央・非対称）
  const q = [];      // 左上（x<0, z<0）の区画。最後に前後左右へ写す

  // 外壁（マップの端）
  add(A, 0, -ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  add(A, 0, ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  add(A, -ARENA, 0, 2, ARENA * 2, 8, C.wall);
  add(A, ARENA, 0, 2, ARENA * 2, 8, C.wall);

  // 壁を開口部（ドア・窓）を避けて並べる
  function side(arr, axis, fixed, from, to, y0, H, color, ops) {
    const cuts = ops.map(o => ({ a: (from + to) / 2 + o.at - o.w / 2, b: (from + to) / 2 + o.at + o.w / 2, t: o.t })).sort((p, r) => p.a - r.a);
    let cur = from;
    const seg = (a, b, yy, hh) => {
      if (b - a <= 0.05 || hh <= 0.01) return;
      if (axis === 'x') add(arr, (a + b) / 2, fixed, b - a, T, hh, color, yy); else add(arr, fixed, (a + b) / 2, T, b - a, hh, color, yy);
    };
    for (const c of cuts) {
      seg(cur, c.a, y0, H);
      if (c.t === 'door') seg(c.a, c.b, y0 + 2.4, H - 2.4);
      else { seg(c.a, c.b, y0, 1.0); seg(c.a, c.b, y0 + 2.1, H - 2.1); }
      cur = c.b;
    }
    seg(cur, to, y0, H);
  }
  const D = (at, w) => ({ t: 'door', at, w: w || 2.2 }), Wn = at => ({ t: 'win', at, w: 1.6 });

  // ---- 外壁（各階）----
  const outer = [
    { n: [D(0, 3), D(-12), D(12), Wn(-17), Wn(-6), Wn(6), Wn(17)], e: [D(0, 2.6), Wn(-4), Wn(4)] },       // 1階：4方向に入口
    { n: [Wn(-15), Wn(-9), Wn(-3), Wn(3), Wn(9), Wn(15)], e: [Wn(-4), Wn(4)] },                            // 2階
    { n: [Wn(-16), Wn(-10), Wn(-3), Wn(3), Wn(10), Wn(16)], e: [Wn(-4), Wn(4)] },                          // 3階
  ];
  outer.forEach((o, k) => {
    side(A, 'x', -BD + T / 2, -BW, BW, L[k], WH, C.ext, o.n);
    side(A, 'x', BD - T / 2, -BW, BW, L[k], WH, C.ext, o.n);
    side(A, 'z', -BW + T / 2, -BD + T, BD - T, L[k], WH, C.ext, o.e);
    side(A, 'z', BW - T / 2, -BD + T, BD - T, L[k], WH, C.ext, o.e);
  });

  // ---- 階段：西（x=-18.8）と東（x=+18.8）。10段、1段 0.35m ----
  const SX = BW - T - 0.9, SW = 1.8, SD = 0.66, RUN = 10 * SD;
  const runs = [ // [階, 西の下端の z, 向き]
    [0, -13.2, 1], [1, 13.2, -1], [2, -13.2, 1],
  ];
  const holes = { 1: [], 2: [], 3: [] }; // 上の階の床にあける穴 { x0, x1, z0, z1 }
  for (const [k, z0, dir] of runs) {
    for (const sx of [-1, 1]) {
      const x = sx * SX, zs = sx < 0 ? z0 : -z0, d = sx < 0 ? dir : -dir;
      for (let i = 1; i <= 10; i++) add(A, x, zs + (i - 0.5) * SD * d, SW, SD, 0.35 * i, C.stair, L[k]);
      const za = Math.min(zs, zs + RUN * d), zb = Math.max(zs, zs + RUN * d);
      holes[k + 1].push({ x0: x - SW / 2, x1: x + SW / 2, z0: za, z1: zb, low: zs, sx });
    }
  }
  // 床（穴あき）。穴は外壁ぞいの細い帯の中だけにあるので、帯を穴の前後で切る
  function slab(y0, hs, color) {
    const xi = BW - T - SW;  // 中央部分の半幅
    add(A, 0, 0, xi * 2, BD * 2, 0.3, color, y0);
    for (const sx of [-1, 1]) {
      add(A, sx * (BW - T / 2), 0, T, BD * 2, 0.3, color, y0);       // 外壁の上
      const h = hs.find(o => o.sx === sx);
      const x0 = sx < 0 ? -BW + T : xi, x1 = sx < 0 ? -xi : BW - T;
      const parts = h ? [[-BD, h.z0], [h.z1, BD]] : [[-BD, BD]];
      for (const [a, b] of parts) if (b - a > 0.05) add(A, (x0 + x1) / 2, (a + b) / 2, x1 - x0, b - a, 0.3, color, y0);
      if (h) { // 穴のまわりの手すり（内側と、階段の下端側）
        const top = y0 + 0.3;
        add(A, sx * (xi - 0.05), (h.z0 + h.z1) / 2, 0.1, h.z1 - h.z0, 1.0, C.rail, top);
        add(A, (x0 + x1) / 2, h.low, x1 - x0, 0.1, 1.0, C.rail, top);
      }
    }
  }
  slab(L[1] - 0.3, holes[1], C.slab);
  slab(L[2] - 0.3, holes[2], C.slab);
  slab(ROOF - 0.3, holes[3], C.roof);

  // ---- 1階：ロビー（柱・受付・四隅の小部屋）----
  for (const [x, z] of [[-6, -5], [-13, -5]]) add(q, x, z, 0.8, 0.8, WH, C.pillar);
  side(q, 'x', -9, -17.4, -9, 0, WH, C.in1, [D(0)]);          // 小部屋の壁（北西）
  side(q, 'z', -9, -BD + T, -9, 0, WH, C.in1, [D(0.5)]);
  add(A, 0, -3, 6, 1, 1.1, C.desk); add(A, 0, 3, 6, 1, 1.1, C.desk); // 受付カウンター
  add(q, -14, -12.5, 2, 1, 1.0, C.desk);                          // 小部屋の机

  // ---- 2階：オフィス（腰の高さの仕切り・会議室）----
  const y2 = L[1];
  add(q, -9, -4, 12, 0.15, 1.3, C.part, y2);
  add(q, -7, -5.5, 0.15, 3, 1.3, C.part, y2); add(q, -12, -5.5, 0.15, 3, 1.3, C.part, y2);
  add(q, -4.5, -6.5, 1.6, 0.8, 0.8, C.desk, y2); add(q, -9.5, -6.5, 1.6, 0.8, 0.8, C.desk, y2);
  side(q, 'x', -10, -16.5, 0, y2, WH, C.part, [D(-1.5)]);         // 会議室の壁（中央で東西がつながる）
  add(q, -8, -12.5, 5, 1.4, 0.8, C.desk, y2);                     // 会議室のテーブル

  // ---- 3階：通路と小部屋（近接戦向け）----
  const y3 = L[2];
  side(q, 'x', -5, -15, 0, y3, WH, C.in3, [D(3.5), D(-3.5)]);   // 中央ホールと北の部屋を分ける壁（ドア2つ）
  side(q, 'z', -7, -BD + T, -5, y3, WH, C.in3, [D(0)]);           // 北の部屋を2つに分ける壁
  add(q, -11, -1.8, 2, 1, 1.2, C.desk, y3);                       // ホールの箱
  add(q, -13, -10, 1.4, 1.4, 1.2, C.desk, y3);
  add(A, -3, 0, 1.6, 1.6, 1.2, C.desk, y3); add(A, 3, 0, 1.6, 1.6, 1.2, C.desk, y3);

  // ---- 屋上：手すり・空調機・給水タンク ----
  for (const sx of [-1, 1]) add(A, sx * (BW - 0.15), 0, 0.3, BD * 2, 1.1, C.rail, ROOF);
  for (const sz of [-1, 1]) add(A, 0, sz * (BD - 0.15), BW * 2 - 0.6, 0.3, 1.1, C.rail, ROOF);
  add(q, -8, -7, 2.5, 2, 1.6, 0x6c7480, ROOF);
  add(A, 0, 0, 3, 3, 2.5, 0x6c7480, ROOF);

  // ---- ビルの外：入口の植え込み・低い壁・車・木 ----
  add(q, -3, -17.5, 1.6, 1, 0.9, C.plant); add(q, -14, -17.5, 1.6, 1, 0.9, C.plant);
  add(q, -26, -6, 0.7, 4, 1.2, C.half); add(q, -26, -20, 4, 0.7, 1.2, C.half); add(q, -10, -24, 4, 0.7, 1.2, C.half);
  add(q, -34, -30, 3, 3, 1.6, C.desk); add(q, -30, -46, 0.7, 4, 1.2, C.half);
  const car = (x, z, axis, color) => {
    add(q, x, z, axis === 'x' ? 4.2 : 1.8, axis === 'x' ? 1.8 : 4.2, 1.0, color);
    add(q, x, z, axis === 'x' ? 2.2 : 1.6, axis === 'x' ? 1.6 : 2.2, 0.55, C.glass, 1.0);
  };
  car(-30, -12, 'z', C.car1); car(-18, -30, 'x', C.car2);
  const tree = (x, z) => { add(q, x, z, 0.5, 0.5, 3.0, C.trunk); add(q, x, z, 2.8, 2.8, 2.0, C.leaf, 2.4); };
  tree(-40, -22); tree(-22, -42); tree(-52, -24);

  // ---- 周りの建物：倉庫（平屋・大）、小さな2階建て、店（平屋） ----
  // floors=2 のときは北の壁ぞいに階段を置き、2階の床に階段の穴をあける
  function annex(cx, cz, w, d, floors, H, color, open1, open2) {
    const walls = (y0, o) => {
      side(q, 'x', cz - d / 2 + T / 2, cx - w / 2, cx + w / 2, y0, H, color, o.n || []);
      side(q, 'x', cz + d / 2 - T / 2, cx - w / 2, cx + w / 2, y0, H, color, o.s || []);
      side(q, 'z', cx - w / 2 + T / 2, cz - d / 2 + T, cz + d / 2 - T, y0, H, color, o.w || []);
      side(q, 'z', cx + w / 2 - T / 2, cz - d / 2 + T, cz + d / 2 - T, y0, H, color, o.e || []);
    };
    walls(0, open1);
    if (floors < 2) { add(q, cx, cz, w + 0.4, d + 0.4, 0.3, C.roof, H); return; }
    const y1 = H + 0.3, n = 10, depth = 0.62, sw = 1.4;
    const hx0 = cx - w / 2 + T, sx0 = hx0 + 0.3, hx1 = sx0 + n * depth;
    const hz0 = cz - d / 2 + T, hz1 = hz0 + sw;
    for (let i = 1; i <= n; i++) add(q, sx0 + (i - 0.5) * depth, hz0 + sw / 2, depth, sw, (y1 / n) * i, C.stair);
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    add(q, cx, (hz1 + z1) / 2, w, z1 - hz1, 0.3, C.slab, H);                 // 2階の床（穴の南側）
    add(q, (x0 + hx0) / 2, (z0 + hz1) / 2, hx0 - x0, hz1 - z0, 0.3, C.slab, H); // 西の壁の上
    add(q, (hx1 + x1) / 2, (z0 + hz1) / 2, x1 - hx1, hz1 - z0, 0.3, C.slab, H); // 穴の東側
    add(q, (hx0 + hx1) / 2, (z0 + hz0) / 2, hx1 - hx0, hz0 - z0, 0.3, C.slab, H); // 北の壁の上
    add(q, (hx0 + hx1) / 2, hz1 + 0.05, hx1 - hx0, 0.1, 1.0, C.rail, y1);     // 穴の手すり
    walls(y1, open2);
    add(q, cx, cz, w + 0.4, d + 0.4, 0.3, C.roof, y1 + H);
  }
  annex(-40, -41, 14, 10, 1, 4.0, 0x8a8172, { s: [D(-3, 3.2), Wn(3.5)], e: [D(0)], n: [Wn(-3), Wn(3)], w: [Wn(0)] });
  annex(-12, -40, 10, 8, 2, 3.0, 0x9c8f7e, { s: [D(1.5), Wn(-2.5)], e: [Wn(0)], w: [Wn(0)], n: [Wn(2)] },
                                           { s: [Wn(-2.5), Wn(2.5)], e: [Wn(0)], w: [Wn(0)], n: [Wn(-2.5), Wn(2.5)] });
  annex(-44, -10, 8, 10, 1, 3.0, 0x7d8a6e, { e: [D(-1.5)], s: [Wn(0)], n: [Wn(0)], w: [Wn(-2.5), Wn(2.5)] });
  add(q, -46, -12, 1, 3, 1.0, C.desk);                                         // 店の棚

  // ---- 建物の中の出現地点（左上の区画。前後左右に写す）----
  const spawnQ = [
    [-11, 0, -11.5],   // 中央のビル 1階の小部屋
    [-14, 3.5, -12.5], // 2階の会議室
    [-10.5, 7.0, -12], // 3階の北の部屋
    [-40, 0, -41],     // 倉庫
    [-9, 0, -38.5],    // 小さな2階建ての1階
    [-12, 3.3, -38.5], // 同じく2階
    [-43, 0, -8],      // 店
  ];
  const spawns = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const [x, y, z] of spawnQ) spawns.push({ x: sx < 0 ? x : -x, y, z: sz < 0 ? z : -z });

  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    for (const b of q) boxes.push(Object.assign({}, b, { x: sx < 0 ? b.x : -b.x, z: sz < 0 ? b.z : -b.z }));
  const points = [
    { name: '1階ロビー', x: 0, y: 0, z: -8.5, r: 4 }, { name: '1階ロビー（南）', x: 0, y: 0, z: 8.5, r: 4 },
    { name: '2階オフィス', x: 0, y: L[1], z: 0, r: 4 },
    { name: '3階ホール', x: 0, y: L[2], z: 0, r: 3.5 },
    { name: '屋上', x: 0, y: ROOF, z: -8, r: 4 },
    { name: '北の広場', x: 0, y: 0, z: -24, r: 4 }, { name: '南の広場', x: 0, y: 0, z: 24, r: 4 },
  ];
  return { ARENA, boxes, ramps, variant: 'office', floors: L.concat([ROOF]), spawns, points };
}

// ---------- 前線基地（拠点確保向け）：西に青の基地、東に赤の基地、真ん中の列に拠点5か所 ----------
function buildFront() {
  const boxes = [], ramps = [];
  const T = 0.3;
  const C = { wall: 0x8f8f89, base: 0x6b6a63, roof: 0x4c5560, bld: 0x9c8f7e, bridge: 0x76746c, ramp: 0x84837b, rail: 0x4d504f,
              half: 0x8a877d, crate: 0x7a6a52, rust: 0x7f5640, olive: 0x59664f, steel: 0x6c7480, plant: 0x6a6658, blue: 0x4f6f96, red: 0x8f4f4a };
  const add = (arr, x, z, w, d, h, color, y0) => arr.push({ x, z, w, d, h, color, y0: y0 || 0 });
  // 壁を開口部（ドア・窓）を避けて並べる
  function side(arr, axis, fixed, from, to, y0, H, color, ops) {
    const cuts = ops.map(o => ({ a: (from + to) / 2 + o.at - o.w / 2, b: (from + to) / 2 + o.at + o.w / 2, t: o.t })).sort((p, r) => p.a - r.a);
    let cur = from;
    const seg = (a, b, yy, hh) => {
      if (b - a <= 0.05 || hh <= 0.01) return;
      if (axis === 'x') add(arr, (a + b) / 2, fixed, b - a, T, hh, color, yy); else add(arr, fixed, (a + b) / 2, T, b - a, hh, color, yy);
    };
    for (const c of cuts) {
      seg(cur, c.a, y0, H);
      if (c.t === 'door') seg(c.a, c.b, y0 + 2.4, H - 2.4);
      else { seg(c.a, c.b, y0, 1.0); seg(c.a, c.b, y0 + 2.1, H - 2.1); }
      cur = c.b;
    }
    seg(cur, to, y0, H);
  }
  const D = (at, w) => ({ t: 'door', at, w: w || 2.4 }), Wn = at => ({ t: 'win', at, w: 1.6 });

  // 外壁
  add(boxes, 0, -ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  add(boxes, 0, ARENA, ARENA * 2 + 2, 2, 8, C.wall);
  add(boxes, -ARENA, 0, 2, ARENA * 2, 8, C.wall);
  add(boxes, ARENA, 0, 2, ARENA * 2, 8, C.wall);

  // ---- 真ん中の列（x=0）：北半分を作って南へ写す ----
  const n = [];
  // 北の建物（拠点・屋内）：東西と南（中央側）にドア、北に窓
  const bz = -38, bw = 14, bd = 10, BH = 3.2;
  side(n, 'x', bz - bd / 2 + T / 2, -bw / 2, bw / 2, 0, BH, C.bld, [Wn(-4), Wn(4)]);
  side(n, 'x', bz + bd / 2 - T / 2, -bw / 2, bw / 2, 0, BH, C.bld, [D(0, 3), Wn(-4.5), Wn(4.5)]);
  side(n, 'z', -bw / 2 + T / 2, bz - bd / 2 + T, bz + bd / 2 - T, 0, BH, C.bld, [D(0)]);
  side(n, 'z', bw / 2 - T / 2, bz - bd / 2 + T, bz + bd / 2 - T, 0, BH, C.bld, [D(0)]);
  add(n, 0, bz, bw + 0.4, bd + 0.4, 0.3, C.roof, BH);
  add(n, -4.5, bz - 2.5, 1.6, 1.2, 1.1, C.crate); add(n, 4.5, bz - 2.5, 1.6, 1.2, 1.1, C.crate); // 中の木箱
  // 北の陸橋（拠点・高さ4）：東西から坂で上がる。下はくぐれる
  const LZ = -18, LH = 4.0;
  add(n, 0, LZ, 10, 4.4, 0.3, C.bridge, LH - 0.3);
  for (const sz of [-1, 1]) add(n, 0, LZ + sz * 2.1, 10, 0.2, 1.0, C.rail, LH);      // 手すり（南北）
  for (const sx of [-1, 1]) add(n, sx * 3.5, LZ, 0.8, 0.8, LH - 0.3, C.bridge);      // 柱
  ramps.push({ x: -11, z: LZ, axis: 'x', len: 12, wid: 4.4, h0: 0, h1: LH, color: C.ramp });
  ramps.push({ x: 11, z: LZ, axis: 'x', len: 12, wid: 4.4, h0: LH, h1: 0, color: C.ramp });
  // 建物と陸橋のあいだの遮蔽物
  add(n, -3, -28, 2.4, 0.7, 1.3, C.half); add(n, 3, -28, 2.4, 0.7, 1.3, C.half);
  for (const b of n) { boxes.push(b); boxes.push(Object.assign({}, b, { z: -b.z })); }
  for (const r of ramps.slice()) ramps.push(Object.assign({}, r, { z: -r.z }));

  // 中央広場（拠点）：低い壁の輪（出入口は4つ）と四隅の植え込み
  for (const [x, z, w, d] of [[-5, -7.5, 5, 0.6], [5, -7.5, 5, 0.6], [-5, 7.5, 5, 0.6], [5, 7.5, 5, 0.6],
                              [-7.5, -5, 0.6, 5], [-7.5, 5, 0.6, 5], [7.5, -5, 0.6, 5], [7.5, 5, 0.6, 5]]) add(boxes, x, z, w, d, 1.2, C.half);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(boxes, sx * 5, sz * 5, 1.2, 1.2, 0.9, C.plant);

  // ---- 西側（青）を作って東側（赤）へ写す ----
  const q = [], qColor = [];
  // 基地：屋根付き。前（東）の壁に出口3つ、中に旗の色の柱
  const X0 = -55, X1 = -42, Z = 12, HB = 3.4;
  side(q, 'x', -Z + T / 2, X0, X1, 0, HB, C.base, [Wn(2)]);
  side(q, 'x', Z - T / 2, X0, X1, 0, HB, C.base, [Wn(2)]);
  side(q, 'z', X1 - T / 2, -Z + T, Z - T, 0, HB, C.base, [D(-7, 3), D(0, 3), D(7, 3)]);
  add(q, (X0 + X1) / 2, 0, X1 - X0, Z * 2, 0.3, C.roof, HB);
  qColor.push(q.length); add(q, -54, 0, 0.6, 3, 3.0, C.blue);           // チームの色の柱（赤側で色を変える）
  // 基地の前の遮蔽物
  add(q, -36, 0, 0.8, 6, 2.4, C.steel);
  add(q, -37, -9, 3, 0.7, 1.3, C.half); add(q, -37, 9, 3, 0.7, 1.3, C.half);
  // 北・南へのルート：コンテナ・木箱・低い壁・小屋
  for (const sz of [-1, 1]) {
    add(q, -30, sz * 26, 6.5, 2.6, 2.6, sz < 0 ? C.rust : C.olive);
    add(q, -22, sz * 9, 2.2, 2.2, 1.4, C.crate); add(q, -21.4, sz * 9.6, 1.3, 1.3, 2.6, C.crate);
    add(q, -15, sz * 30, 0.7, 4, 1.3, C.half);
    add(q, -26, sz * 40, 2.6, 6.5, 2.6, C.steel);
    add(q, -16, sz * 46, 3, 3, 1.6, C.crate);
    add(q, -40, sz * 22, 4, 0.7, 1.3, C.half);
    // 小屋（ドアは中央側）
    const hx = -38, hz = sz * 44, hw = 6, hd = 5;
    side(q, 'x', hz - hd / 2 + T / 2, hx - hw / 2, hx + hw / 2, 0, 3.0, C.bld, sz < 0 ? [] : [D(0)]);
    side(q, 'x', hz + hd / 2 - T / 2, hx - hw / 2, hx + hw / 2, 0, 3.0, C.bld, sz < 0 ? [D(0)] : []);
    side(q, 'z', hx - hw / 2 + T / 2, hz - hd / 2 + T, hz + hd / 2 - T, 0, 3.0, C.bld, [Wn(0)]);
    side(q, 'z', hx + hw / 2 - T / 2, hz - hd / 2 + T, hz + hd / 2 - T, 0, 3.0, C.bld, [D(0)]);
    add(q, hx, hz, hw + 0.4, hd + 0.4, 0.3, C.roof, 3.0);
  }
  add(q, -18, 0, 0.7, 3.5, 1.3, C.half);                                     // 中央広場の手前
  q.forEach((b, i) => {
    boxes.push(b);
    const m = Object.assign({}, b, { x: -b.x });
    if (qColor.includes(i)) m.color = C.red;
    boxes.push(m);
  });

  // 出現地点：基地の中と、少し前に出た2か所（このマップはここだけ）
  const spawnQ = [[-50, 0, -8], [-50, 0, -4], [-50, 0, 0], [-50, 0, 4], [-50, 0, 8], [-46, 0, -6], [-46, 0, 6], [-38, 0, -44], [-38, 0, 44]];
  const spawns = [];
  for (const [x, y, z] of spawnQ) { spawns.push({ x, y, z }); spawns.push({ x: -x, y, z }); }
  const points = [
    { name: '中央広場', x: 0, y: 0, z: 0, r: 4.5 },
    { name: '北の陸橋', x: 0, y: LH, z: LZ, r: 3.5 }, { name: '南の陸橋', x: 0, y: LH, z: -LZ, r: 3.5 },
    { name: '北の建物', x: 0, y: 0, z: bz, r: 4 }, { name: '南の建物', x: 0, y: 0, z: -bz, r: 4 },
  ];
  return { ARENA, boxes, ramps, variant: 'front', spawns, spawnsOnly: true, points };
}

// ---------- 当たり判定 ----------
function createCollision(map) {
  const colliders = map.boxes.map(b => ({ minX: b.x - b.w / 2, maxX: b.x + b.w / 2, minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2, bottom: b.y0 || 0, top: (b.y0 || 0) + b.h }));
  const ramps = map.ramps.map(r => {
    const hx = r.axis === 'x' ? r.len / 2 : r.wid / 2, hz = r.axis === 'x' ? r.wid / 2 : r.len / 2;
    return { minX: r.x - hx, maxX: r.x + hx, minZ: r.z - hz, maxZ: r.z + hz, axis: r.axis, h0: r.h0, h1: r.h1, top: Math.max(r.h0, r.h1) };
  });

  // 近くの箱だけを調べるための区画（4m 四方）
  const CELL = 4, NB = Math.ceil((map.ARENA * 2 + 8) / CELL), OFF = map.ARENA + 4;
  const buckets = Array.from({ length: NB * NB }, () => []);
  const bi = v => Math.max(0, Math.min(NB - 1, Math.floor((v + OFF) / CELL)));
  colliders.forEach(c => { for (let j = bi(c.minZ); j <= bi(c.maxZ); j++) for (let i = bi(c.minX); i <= bi(c.maxX); i++) buckets[j * NB + i].push(c); });
  let stamp = 0;
  colliders.forEach(c => { c._s = 0; });
  // 長方形 [x0,x1]×[z0,z1] にかかりそうな箱（重複なし）
  function near(x0, z0, x1, z1) {
    stamp++;
    const out = [];
    for (let j = bi(z0); j <= bi(z1); j++) for (let i = bi(x0); i <= bi(x1); i++)
      for (const c of buckets[j * NB + i]) if (c._s !== stamp) { c._s = stamp; out.push(c); }
    return out;
  }

  function rampHeight(r, x, z) {
    const t = r.axis === 'x' ? (x - r.minX) / (r.maxX - r.minX) : (z - r.minZ) / (r.maxZ - r.minZ);
    return r.h0 + (r.h1 - r.h0) * Math.max(0, Math.min(1, t));
  }
  function clearAt(x, z, r) {
    for (const c of near(x - r, z - r, x + r, z + r)) if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return false;
    for (const c of ramps) if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return false;
    return true;
  }
  // 経路探索用の床の高さ。宙に浮いた板（屋根・2階の床・窓の上の壁）は無視し、その下を歩ける場所として扱う
  function surfaceAt(x, z) {
    let g = 0;
    for (const c of near(x, z, x, z)) if (c.bottom < 0.3 && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) g = Math.max(g, c.top);
    for (const c of ramps) if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) g = Math.max(g, rampHeight(c, x, z));
    return g;
  }

  // その場所で立てる床の高さの一覧（低い順）。地面・箱の上・坂の上・2階の床・屋上など、頭上に 1.7m の空きがあるものだけ
  function standHeights(x, z) {
    const cs = near(x, z, x, z).filter(c => x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ);
    const rs = ramps.filter(r => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
    const cand = [0];
    for (const c of cs) cand.push(c.top);
    for (const r of rs) cand.push(rampHeight(r, x, z));
    cand.sort((p, q) => p - q);
    const out = [];
    for (const h of cand) {
      if (out.length && h - out[out.length - 1] < 0.1) continue;
      let free = true;
      for (const c of cs) if (c.bottom < h + 1.7 && c.top > h + 0.08) { free = false; break; }
      if (free) for (const r of rs) if (rampHeight(r, x, z) > h + 0.08) { free = false; break; }
      if (free) out.push(h);
    }
    return out;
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
    for (const c of near(pos.x - r, pos.z - r, pos.x + r, pos.z + r)) if (c.top - feetY > STEP && feetY + BODY > c.bottom) pushCircle(pos, r, c); // 頭より上の板はくぐれる
    for (const c of ramps) {
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX)), cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      if (rampHeight(c, cx, cz) - feetY > RAMP_CLIMB) pushCircle(pos, r, c); // 坂の側面
    }
  }
  function groundAt(x, z, r, feetY) {
    let g = 0;
    for (const c of near(x - r, z - r, x + r, z + r))
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ && feetY >= c.top - STEP) g = Math.max(g, c.top);
    for (const c of ramps)
      if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
        const h = rampHeight(c, x, z);
        if (feetY >= h - RAMP_CLIMB) g = Math.max(g, h);
      }
    return g;
  }

  // 頭上の板（屋根・2階の床）の下の高さ。なければ Infinity
  function ceilingAt(x, z, r, feetY) {
    let c0 = Infinity;
    for (const c of near(x - r, z - r, x + r, z + r))
      if (c.bottom > feetY + 0.5 && x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) c0 = Math.min(c0, c.bottom);
    return c0;
  }

  // 線分と箱（y は bottom〜top）の交差範囲 [t0,t1]
  function slab(ax, ay, az, dx, dy, dz, c, tMax) {
    let t0 = 0, t1 = tMax;
    const axes = [[ax, dx, c.minX, c.maxX], [ay, dy, c.bottom || 0, c.top], [az, dz, c.minZ, c.maxZ]];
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

  return { ARENA: map.ARENA, colliders, ramps, rampHeight, clearAt, surfaceAt, standHeights, pushOut, groundAt, ceilingAt, segHit };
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
function spawnPoints(col, rand, extra, onlyExtra) {
  rand = rand || Math.random;
  const pts = [];
  for (const e of extra || []) {
    const hs = col.standHeights(e.x, e.z);
    const p = { x: e.x, z: e.z };
    col.pushOut(p, 0.6, e.y);
    const ok = hs.some(h => Math.abs(h - e.y) < 0.05) && Math.hypot(p.x - e.x, p.z - e.z) < 1e-6 && col.ceilingAt(e.x, e.z, 0.4, e.y) > e.y + 1.9;
    if (ok) pts.push({ x: e.x, y: e.y, z: e.z, indoor: true });
  }
  if (onlyExtra && pts.length) return pts; // マップが出現地点を決めているときはそれだけを使う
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
