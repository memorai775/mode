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
  // オフィスビル：各階の天井に照明（影なし）。中が暗くなりすぎないように
  if (map.variant === 'office') {
    for (const y of [2.9, 6.4, 9.9]) for (const x of [-10, 10]) {
      const lt = new THREE.PointLight(0xfff1dc, 0.7, 26, 1.5);
      lt.position.set(x, y, 0);
      root.add(lt);
    }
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
  // 出現地点：外周＋マップが用意した屋内の点（オフィスビルだけ）
  const spawns = DA.spawnPoints(col, null, map.spawns, map.spawnsOnly).map(p => new THREE.Vector3(p.x, p.y || 0, p.z));
  // 敵から遠い候補の上位3割の中からランダムに選ぶ（毎回同じ場所や、奥まった場所ばかりにならないように）
  function pickSpawn(others, team) {
    const list = team === 0 || team === 1 ? spawns.filter(s => (team === 0 ? s.x < -5 : s.x > 5)) : spawns;
    const scored = list.map(s => {
      let d = Infinity;
      for (const o of others) d = Math.min(d, s.distanceTo(o));
      return [d, s];
    }).sort((a, b) => b[0] - a[0]);
    const top = scored.slice(0, Math.max(3, Math.ceil(scored.length * 0.3)));
    return top[(Math.random() * top.length) | 0][1].clone();
  }


  // ---------- ボット用の経路探索（1m グリッド + A*。1マスに複数の床を持てる） ----------
  // 地面・2階・3階・屋上のように床が重なる場所でも、床ごとに「歩ける点（ノード）」を作る
  const N = ARENA * 2;
  const OFFS = [[-0.45, 0], [0.45, 0], [0, -0.45], [0, 0.45], [-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]; // 体の幅ぶん周りも見る
  const nodeH = [], nodeCell = [];
  const cellStart = new Int32Array(N * N + 1);
  for (let k = 0; k < N * N; k++) {
    cellStart[k] = nodeH.length;
    const i = k % N, j = (k / N) | 0, x = -ARENA + i + 0.5, z = -ARENA + j + 0.5;
    if (Math.abs(x) > ARENA - 1.5 || Math.abs(z) > ARENA - 1.5) continue; // 外壁の上や外は使わない
    for (const h of col.standHeights(x, z)) {
      if (h > 12) continue;
      // 周りも同じくらいの高さに立てるか（壁のふち・手すりの上・段差のふちは通らない）
      let ok = true;
      for (const [ox, oz] of OFFS) {
        const hs = col.standHeights(x + ox, z + oz);
        if (!hs.some(v => Math.abs(v - h) <= 0.8)) { ok = false; break; }
      }
      if (ok) { nodeH.push(h); nodeCell.push(k); }
    }
  }
  cellStart[N * N] = nodeH.length;
  const NN = nodeH.length;
  const nodePos = n => new THREE.Vector3(-ARENA + (nodeCell[n] % N) + 0.5, nodeH[n], -ARENA + ((nodeCell[n] / N) | 0) + 0.5);
  // マス k の中で、高さ h から行ける床（h+0.8 以下で一番高いもの）
  function stepTo(k, h) {
    let best = -1;
    for (let n = cellStart[k]; n < cellStart[k + 1]; n++) if (nodeH[n] <= h + 0.8 && (best < 0 || nodeH[n] > nodeH[best])) best = n;
    return best;
  }
  // 位置に一番近いノード（高さも近いもの）
  function nodeNear(v) {
    const i0 = Math.max(0, Math.min(N - 1, Math.floor(v.x + ARENA))), j0 = Math.max(0, Math.min(N - 1, Math.floor(v.z + ARENA)));
    for (let r = 0; r < 5; r++) {
      let best = -1, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (r && Math.abs(di) !== r && Math.abs(dj) !== r) continue;
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const k = j * N + i;
        for (let n = cellStart[k]; n < cellStart[k + 1]; n++) {
          const dh = Math.abs(nodeH[n] - v.y);
          if (dh > 1.5) continue;
          const d = dh * 2 + Math.hypot(di, dj);
          if (d < bd) { bd = d; best = n; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  const gScore = new Float32Array(NN), came = new Int32Array(NN), stamp = new Uint32Array(NN), closed = new Uint32Array(NN);
  let run = 0;
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  function findPath(from, to) {
    const s = nodeNear(from), goal = nodeNear(to);
    if (s < 0 || goal < 0) return null;
    run++;
    const gk = nodeCell[goal], gi = gk % N, gj = (gk / N) | 0;
    const hfun = n => { const k = nodeCell[n], di = Math.abs(k % N - gi), dj = Math.abs(((k / N) | 0) - gj); return Math.max(di, dj) + 0.414 * Math.min(di, dj) + Math.abs(nodeH[n] - nodeH[goal]) * 1.5; };
    // 二分ヒープ
    const heap = [], push = (k, f) => { heap.push([f, k]); let n = heap.length - 1; while (n > 0) { const p = (n - 1) >> 1; if (heap[p][0] <= heap[n][0]) break; [heap[p], heap[n]] = [heap[n], heap[p]]; n = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let n = 0; for (;;) { const l = 2 * n + 1, r = l + 1; let m = n; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === n) break; [heap[m], heap[n]] = [heap[n], heap[m]]; n = m; } } return top; };
    stamp[s] = run; gScore[s] = 0; came[s] = -1; push(s, hfun(s));
    let best = s, bestH = hfun(s), steps = 0;
    while (heap.length && steps++ < 30000) {
      const a = pop()[1];
      if (closed[a] === run) continue;
      closed[a] = run;
      if (a === goal) { best = a; break; }
      const ha = hfun(a);
      if (ha < bestH) { bestH = ha; best = a; }
      const k = nodeCell[a], i = k % N, j = (k / N) | 0, h = nodeH[a];
      for (const [di, dj, cost] of DIRS) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const b = stepTo(nj * N + ni, h);
        if (b < 0 || closed[b] === run) continue;
        const dh = nodeH[b] - h;
        if (dh < -4.5) continue;                                    // 飛び降りは4.5mまで
        if (di && dj) {                                             // 角はすり抜けない
          const p1 = stepTo(j * N + ni, h), p2 = stepTo(nj * N + i, h);
          if (p1 < 0 || p2 < 0 || Math.abs(nodeH[p1] - h) > 0.8 || Math.abs(nodeH[p2] - h) > 0.8) continue;
        }
        const g = gScore[a] + cost + (dh < -0.8 ? 2 : 0);
        if (stamp[b] !== run || g < gScore[b]) { stamp[b] = run; gScore[b] = g; came[b] = a; push(b, g + hfun(b)); }
      }
    }
    // 経路を組み立て、向きや高さが変わる点だけ残す
    const ns = [];
    for (let n = best; n !== -1; n = came[n]) ns.push(n);
    ns.reverse();
    const pts = [];
    for (let m = 1; m < ns.length; m++) {
      const prev = ns[m - 1], cur = ns[m], next = ns[m + 1];
      const keep = next === undefined || (nodeCell[cur] - nodeCell[prev]) !== (nodeCell[next] - nodeCell[cur]) || Math.abs(nodeH[cur] - nodeH[prev]) > 0.05;
      if (keep) pts.push(nodePos(cur));
    }
    return pts;
  }
  function randomWalkable() {
    if (!NN) return new THREE.Vector3(0, 0, 30);
    return nodePos((Math.random() * NN) | 0);
  }

  function dispose() {
    scene.remove(root);
    root.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
  }

  return { ARENA, variant: map.variant, points: map.points || [], colliders, ramps, floor, pushOut, groundAt, ceilingAt, segHit, pickSpawn, clearAt, findPath, randomWalkable, dispose };
}

DA.createWorld = createWorld;
})(window.DA);
