// アリーナと当たり判定（箱・坂・階段で高低差をつくる）
(function (DA) {
'use strict';

const ARENA = 56;       // 中心から外壁までの距離（112m 四方）
const STEP = 0.45;      // 歩いて上れる段差の高さ
const RAMP_CLIMB = 0.6; // 坂に乗れる高さの余裕

function createWorld(scene, renderer) {
  const colliders = []; // 箱 {minX,maxX,minZ,maxZ,top,mesh}
  const ramps = [];     // 坂 {minX,maxX,minZ,maxZ,axis,h0,h1,top}

  // ---------- 床（コンクリート） ----------
  const gc = document.createElement('canvas'); gc.width = gc.height = 128;
  const gx = gc.getContext('2d');
  gx.fillStyle = '#8b8c88'; gx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 420; i++) { gx.fillStyle = Math.random() < 0.5 ? `rgba(40,40,36,${Math.random() * 0.1})` : `rgba(255,255,250,${Math.random() * 0.06})`; gx.fillRect(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 4, 2 + Math.random() * 4); }
  gx.strokeStyle = '#6a6b67'; gx.lineWidth = 2; gx.strokeRect(0, 0, 128, 128);
  const gridTex = new THREE.CanvasTexture(gc);
  gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping;
  gridTex.repeat.set(ARENA / 2, ARENA / 2);
  gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2, ARENA * 2), new THREE.MeshStandardMaterial({ map: gridTex, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const mats = {};
  const mat = color => mats[color] || (mats[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 }));

  function addBox(x, z, w, d, h, color) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, h / 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: h, mesh: m });
  }

  // 坂：axis 方向に長さ len、幅 wid。座標が小さい側の高さ h0、大きい側の高さ h1
  function addRamp(x, z, axis, len, wid, h0, h1, color) {
    const s = new THREE.Shape();
    s.moveTo(-len / 2, 0); s.lineTo(len / 2, 0); s.lineTo(len / 2, h1); s.lineTo(-len / 2, h0); s.lineTo(-len / 2, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: wid, bevelEnabled: false });
    geo.translate(0, 0, -wid / 2);
    const m = new THREE.Mesh(geo, mat(color));
    if (axis === 'z') m.rotation.y = -Math.PI / 2; // 長さ方向を +Z に向ける
    m.position.set(x, 0, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    const hx = axis === 'x' ? len / 2 : wid / 2, hz = axis === 'x' ? wid / 2 : len / 2;
    ramps.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, axis, h0, h1, top: Math.max(h0, h1) });
  }

  // 階段：(x,z) を下端として、axis 方向に dir（+1/-1）へ from の高さから to の高さまで上る
  function addStairs(x, z, axis, dir, from, to, wid, depth, color) {
    const n = Math.ceil((to - from) / 0.38);
    const rise = (to - from) / n;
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

  // ---------- 判定 ----------
  function rampHeight(r, x, z) {
    const t = r.axis === 'x' ? (x - r.minX) / (r.maxX - r.minX) : (z - r.minZ) / (r.maxZ - r.minZ);
    return r.h0 + (r.h1 - r.h0) * Math.max(0, Math.min(1, t));
  }

  function clearAt(x, z, r) {
    for (const c of colliders.concat(ramps)) if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return false;
    return true;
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
    for (const [o, d, mn, mx] of [[ax, dx, c.minX, c.maxX], [ay, dy, 0, c.top], [az, dz, c.minZ, c.maxZ]]) {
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

  // ---------- 出現地点 ----------
  const spawns = [];
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2, r = a % 2 ? 47 : 33;
    let x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    for (let k = 0; k < 40 && !clearAt(x, z, 2.5); k++) { x = Math.cos(ang) * r + (Math.random() - 0.5) * 8; z = Math.sin(ang) * r + (Math.random() - 0.5) * 8; }
    if (clearAt(x, z, 2.5)) spawns.push(new THREE.Vector3(x, 0, z));
  }
  function pickSpawn(others) {
    let best = spawns[0], bestD = -1;
    for (const s of spawns) {
      let d = Infinity;
      for (const o of others) d = Math.min(d, s.distanceTo(o));
      d += Math.random() * 10;
      if (d > bestD) { bestD = d; best = s; }
    }
    return best.clone();
  }

  // ---------- ボット用の経路探索（1m グリッド + A*） ----------
  const N = ARENA * 2;
  const navH = new Float32Array(N * N), navOk = new Uint8Array(N * N);
  function surfaceAt(x, z) {
    let g = 0;
    for (const c of colliders) if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) g = Math.max(g, c.top);
    for (const c of ramps) if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) g = Math.max(g, rampHeight(c, x, z));
    return g;
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -ARENA + i + 0.5, z = -ARENA + j + 0.5;
    const hs = [surfaceAt(x, z)];
    for (const [ox, oz] of [[-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5], [-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) hs.push(surfaceAt(x + ox, z + oz)); // 体の幅ぶん周りも見る
    const k = j * N + i;
    navH[k] = hs[0];
    navOk[k] = (Math.max(...hs) - Math.min(...hs) <= 0.8 && hs[0] < 7) ? 1 : 0; // 段差のふちや壁の上は通らない
  }
  const cellOf = v => {
    const i = Math.max(0, Math.min(N - 1, Math.floor(v.x + ARENA))), j = Math.max(0, Math.min(N - 1, Math.floor(v.z + ARENA)));
    return j * N + i;
  };
  // 一番近い歩けるマス（高さも近いもの）
  function nearestOk(k, y) {
    if (navOk[k] && Math.abs(navH[k] - y) < 1) return k;
    const i0 = k % N, j0 = (k / N) | 0;
    for (let r = 1; r < 5; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const kk = j * N + i;
      if (navOk[kk] && Math.abs(navH[kk] - y) < 1.2) return kk;
    }
    return navOk[k] ? k : -1;
  }
  const gScore = new Float32Array(N * N), came = new Int32Array(N * N), stamp = new Uint32Array(N * N), closed = new Uint32Array(N * N);
  let run = 0;
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  function findPath(from, to) {
    const s = nearestOk(cellOf(from), from.y), goal = nearestOk(cellOf(to), to.y);
    if (s < 0 || goal < 0) return null;
    run++;
    const gi = goal % N, gj = (goal / N) | 0;
    const hfun = k => { const di = Math.abs(k % N - gi), dj = Math.abs(((k / N) | 0) - gj); return Math.max(di, dj) + 0.414 * Math.min(di, dj) + Math.abs(navH[k] - navH[goal]); };
    // 二分ヒープ
    const heap = [], push = (k, f) => { heap.push([f, k]); let n = heap.length - 1; while (n > 0) { const p = (n - 1) >> 1; if (heap[p][0] <= heap[n][0]) break; [heap[p], heap[n]] = [heap[n], heap[p]]; n = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let n = 0; for (;;) { const l = 2 * n + 1, r = l + 1; let m = n; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === n) break; [heap[m], heap[n]] = [heap[n], heap[m]]; n = m; } } return top; };
    stamp[s] = run; gScore[s] = 0; came[s] = -1; push(s, hfun(s));
    let best = s, bestH = hfun(s), steps = 0;
    while (heap.length && steps++ < 20000) {
      const k = pop()[1];
      if (closed[k] === run) continue;
      closed[k] = run;
      if (k === goal) { best = k; break; }
      const hk = hfun(k);
      if (hk < bestH) { bestH = hk; best = k; }
      const i = k % N, j = (k / N) | 0;
      for (const [di, dj, cost] of DIRS) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const nk = nj * N + ni;
        if (!navOk[nk] || closed[nk] === run) continue;
        const dh = navH[nk] - navH[k];
        if (dh > 0.8 || dh < -4.5) continue;                       // 1マス(1m)で上れるのは階段2段分まで、飛び降りは4.5mまで
        if (di && dj && (!navOk[j * N + ni] || !navOk[nj * N + i])) continue; // 角はすり抜けない
        const g = gScore[k] + cost + (dh < -0.6 ? 2 : 0);
        if (stamp[nk] !== run || g < gScore[nk]) { stamp[nk] = run; gScore[nk] = g; came[nk] = k; push(nk, g + hfun(nk)); }
      }
    }
    // 経路を組み立て、向きが変わる点だけ残す
    const cells = [];
    for (let k = best; k !== -1; k = came[k]) cells.push(k);
    cells.reverse();
    const pts = [];
    for (let n = 1; n < cells.length; n++) {
      const prev = cells[n - 1], cur = cells[n], next = cells[n + 1];
      const keep = next === undefined || (cur - prev) !== (next - cur) || Math.abs(navH[cur] - navH[prev]) > 0.05;
      if (keep) pts.push(new THREE.Vector3(-ARENA + (cur % N) + 0.5, navH[cur], -ARENA + ((cur / N) | 0) + 0.5));
    }
    return pts;
  }
  function randomWalkable() {
    for (let t = 0; t < 50; t++) { const k = (Math.random() * N * N) | 0; if (navOk[k]) return new THREE.Vector3(-ARENA + (k % N) + 0.5, navH[k], -ARENA + ((k / N) | 0) + 0.5); }
    return new THREE.Vector3(0, 0, 30);
  }

  return { ARENA, colliders, ramps, floor, pushOut, groundAt, segHit, pickSpawn, clearAt, findPath, randomWalkable };
}

DA.createWorld = createWorld;
})(window.DA);
