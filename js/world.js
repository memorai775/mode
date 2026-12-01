// アリーナと当たり判定
(function (DA) {
'use strict';

const ARENA = 32;

function createWorld(scene, renderer) {
  const colliders = []; // {minX,maxX,minZ,maxZ,top,mesh}

  // 床（グリッドはキャンバステクスチャ）
  const gc = document.createElement('canvas'); gc.width = gc.height = 128;
  const gx = gc.getContext('2d');
  // コンクリートの床（汚れと目地）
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

  function addBox(x, z, w, d, h, color) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 }));
    m.position.set(x, h / 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: h, mesh: m });
  }

  const WALL = 0x9a9a94;
  addBox(0, -ARENA, ARENA * 2 + 2, 2, 6, WALL);
  addBox(0, ARENA, ARENA * 2 + 2, 2, 6, WALL);
  addBox(-ARENA, 0, 2, ARENA * 2, 6, WALL);
  addBox(ARENA, 0, 2, ARENA * 2, 6, WALL);

  // 中央の高台と四隅の柱（左右対称で対戦向き）
  addBox(0, 0, 6, 6, 1.2, 0x76746c);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(sx * 12, sz * 12, 2, 2, 5, 0x5e615e);
    addBox(sx * 20, sz * 6, 5, 1.5, 2.2, 0x59664f);
    addBox(sx * 6, sz * 20, 1.5, 5, 2.2, 0x59664f);
    addBox(sx * 24, sz * 24, 4, 4, 1.4, 0x7f5640);
    addBox(sx * 5, sz * 9, 2.5, 1.2, 1.1, 0x6c7480);
  }
  // 再現性のある乱数で小さな遮蔽物
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 14; i++) {
    const x = (rnd() * 2 - 1) * 27, z = (rnd() * 2 - 1) * 27;
    if (Math.hypot(x, z) < 6) continue;
    const w = 1.2 + rnd() * 2.5, d = 1.2 + rnd() * 2.5, h = 1 + rnd() * 2.2;
    addBox(x, z, w, d, h, [0x7d7f7a, 0x59664f, 0x7f5640, 0x6c7480, 0x958f7e][Math.floor(rnd() * 5)]);
  }

  // 円柱（ファイター）を箱から押し出す
  function pushOut(pos, r, feetY) {
    for (const c of colliders) {
      if (feetY >= c.top - 0.05) continue;
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x += (dx / d) * (r - d);
        pos.z += (dz / d) * (r - d);
      } else {
        const o = [[pos.x - c.minX + r, -1, 0], [c.maxX - pos.x + r, 1, 0], [pos.z - c.minZ + r, 0, -1], [c.maxZ - pos.z + r, 0, 1]].sort((a, b) => a[0] - b[0])[0];
        pos.x += o[1] * o[0]; pos.z += o[2] * o[0];
      }
    }
  }

  function groundAt(x, z, r, feetY) {
    let g = 0;
    for (const c of colliders)
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ && feetY >= c.top - 0.35) g = Math.max(g, c.top);
    return g;
  }

  // 線分 a→b が最初に箱か床にぶつかる割合 t（0〜1）。なければ null
  function segHit(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    let best = null;
    if (by < 0 && ay >= 0) best = ay / (ay - by);
    for (const c of colliders) {
      let t0 = 0, t1 = best == null ? 1 : best;
      const slabs = [[ax, dx, c.minX, c.maxX], [ay, dy, 0, c.top], [az, dz, c.minZ, c.maxZ]];
      let ok = true;
      for (const [o, d, mn, mx] of slabs) {
        if (Math.abs(d) < 1e-9) { if (o < mn || o > mx) { ok = false; break; } continue; }
        let ta = (mn - o) / d, tb = (mx - o) / d;
        if (ta > tb) { const t = ta; ta = tb; tb = t; }
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) { ok = false; break; }
      }
      if (ok) best = t0;
    }
    return best;
  }

  function clearAt(x, z, r) {
    for (const c of colliders)
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return false;
    return true;
  }

  // 出現地点（他のファイターから遠い場所を選ぶ）
  const spawns = [];
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2, r = a % 2 ? 26 : 16;
    let x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    // 壁の目の前に出ないよう、周り2.5mに障害物がない場所を探す
    for (let k = 0; k < 40 && !clearAt(x, z, 2.5); k++) { x = Math.cos(ang) * r + (Math.random() - 0.5) * 6; z = Math.sin(ang) * r + (Math.random() - 0.5) * 6; }
    if (clearAt(x, z, 2.5)) spawns.push(new THREE.Vector3(x, 0, z));
  }
  function pickSpawn(others) {
    let best = spawns[0], bestD = -1;
    for (const s of spawns) {
      let d = Infinity;
      for (const o of others) d = Math.min(d, s.distanceTo(o));
      d += Math.random() * 6;
      if (d > bestD) { bestD = d; best = s; }
    }
    return best.clone();
  }

  return { ARENA, colliders, floor, pushOut, groundAt, segHit, pickSpawn };
}

DA.createWorld = createWorld;
})(window.DA);
