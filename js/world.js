// アリーナの描画とボット用の経路探索（形と当たり判定は js/map.js）
(function (DA) {
'use strict';

const ARENA = DA.ARENA;

function createWorld(scene, renderer, variant) {
  const map = DA.buildMap(variant);
  const root = new THREE.Group(); // このマップの見た目をまとめる（差し替えるときに丸ごと外す）
  scene.add(root);
  const col = DA.createCollision(map);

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
  root.add(floor);

  // ---------- マップの形（js/map.js）を描く ----------
  const mats = {};
  const mat = color => mats[color] || (mats[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 }));
  // 同じ色の箱は1つの形にまとめて描く（描く回数を減らして軽くする）
  const byColor = new Map();
  for (const b of map.boxes) {
    const g = new THREE.BoxGeometry(b.w, b.h, b.d).toNonIndexed();
    g.translate(b.x, (b.y0 || 0) + b.h / 2, b.z);
    if (!byColor.has(b.color)) byColor.set(b.color, []);
    byColor.get(b.color).push(g);
  }
  for (const [color, list] of byColor) {
    const n = list.reduce((s, g) => s + g.attributes.position.count, 0);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const g of list) {
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
      o += g.attributes.position.count; g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat(color));
    m.castShadow = m.receiveShadow = true;
    root.add(m);
  }
  for (const r of map.ramps) {
    const s = new THREE.Shape();
    s.moveTo(-r.len / 2, 0); s.lineTo(r.len / 2, 0); s.lineTo(r.len / 2, r.h1); s.lineTo(-r.len / 2, r.h0); s.lineTo(-r.len / 2, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: r.wid, bevelEnabled: false });
    geo.translate(0, 0, -r.wid / 2);
    const m = new THREE.Mesh(geo, mat(r.color));
    if (r.axis === 'z') m.rotation.y = -Math.PI / 2; // 長さ方向を +Z に向ける
    m.position.set(r.x, 0, r.z);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
  }
  // 練習場：距離の数字を床の線の横に立てる
  if (map.variant === 'range') {
    for (const d of DA.RANGE_MARKS) {
      const c = document.createElement('canvas'); c.width = 128; c.height = 64;
      const x = c.getContext('2d');
      x.font = 'bold 44px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,.6)'; x.strokeText(d + 'm', 64, 32);
      x.fillStyle = '#f2efe6'; x.fillText(d + 'm', 64, 32);
      for (const sx of [-1, 1]) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
        sp.scale.set(2.4, 1.2, 1);
        sp.position.set(sx * 21.5, 1.2, DA.RANGE_START.z - d);
        root.add(sp);
      }
    }
  }
  const { colliders, ramps, rampHeight, clearAt, surfaceAt, pushOut, groundAt, ceilingAt, segHit } = col;

  // ---------- 出現地点（チーム戦では左右に分かれる） ----------
  const spawns = DA.spawnPoints(col).map(p => new THREE.Vector3(p.x, 0, p.z));
  function pickSpawn(others, team) {
    const list = team === 0 || team === 1 ? spawns.filter(s => (team === 0 ? s.x < -5 : s.x > 5)) : spawns;
    let best = list[0], bestD = -1;
    for (const s of list) {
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

  function dispose() {
    scene.remove(root);
    root.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
  }

  return { ARENA, variant: map.variant, colliders, ramps, floor, pushOut, groundAt, ceilingAt, segHit, pickSpawn, clearAt, findPath, randomWalkable, dispose };
}

DA.createWorld = createWorld;
})(window.DA);
