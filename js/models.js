// 3Dモデル：武器（設定に応じて形が変わる）とファイター
(function (DA) {
'use strict';

const metal = (c, m = 0.3, r = 0.5) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r });
const glowMat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.1, emissive: new THREE.Color(c).multiplyScalar(0.25) });

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function cyl(r, len, mat, x = 0, y = 0, z = 0) { // z軸方向の円柱
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// 武器メッシュ：原点がグリップ、前方が -Z。muzzle / tip に先端の位置を持つ
function buildWeaponMesh(s) {
  return s.kind === 'gun' ? buildGun(s) : buildSword(s);
}

function buildGun(s) {
  const g = new THREE.Group();
  const dark = metal(0x3b3f47), mid = metal(0x6b707a), accent = glowMat(s.color);
  const L = { pistol: 0.26, rifle: 0.5, shotgun: 0.55, sniper: 0.62 }[s.type];
  const barrelBase = { pistol: 0.1, rifle: 0.28, shotgun: 0.32, sniper: 0.5 }[s.type];
  const bMul = { short: 0.55, std: 1, long: 1.5 }[s.parts.barrel] || 1;
  const bl = barrelBase * bMul;
  const H = s.type === 'shotgun' ? 0.14 : 0.12;

  const front = -(L - 0.06);
  g.add(box(0.09, H, L, dark, 0, 0.06, 0.06 - L / 2));                       // 機関部
  g.add(box(0.092, 0.018, L * 0.8, accent, 0, 0.06 + H / 2 - 0.02, 0.06 - L / 2)); // 発光ライン
  const br = s.type === 'shotgun' ? 0.032 : s.type === 'sniper' ? 0.022 : 0.02;
  g.add(cyl(br, bl, mid, 0, 0.08, front - bl / 2));                            // 銃身
  if (s.type === 'shotgun') g.add(cyl(0.025, bl * 0.85 + L * 0.5, dark, 0, 0.02, front - bl * 0.35)); // チューブ
  const grip = box(0.07, 0.16, 0.09, dark, 0, -0.06, 0.02);
  grip.rotation.x = 0.25;
  g.add(grip);
  // マガジン
  const magH = { quick: 0.09, std: 0.15, ext: 0.25 }[s.parts.mag] || 0.15;
  if (s.type !== 'shotgun') {
    const mg = box(0.06, magH, 0.08, mid, 0, -magH / 2, s.type === 'pistol' ? 0.02 : -L * 0.35);
    if (s.type === 'pistol') mg.visible = false; // ハンドガンはグリップ内
    else mg.rotation.x = -0.12;
    g.add(mg);
    g.add(box(0.062, 0.02, 0.082, accent, 0, -magH + 0.01, s.type === 'pistol' ? 0.02 : -L * 0.35));
  } else {
    g.add(box(0.07, 0.03 + magH * 0.15, 0.2, mid, 0, 0.0, front + 0.1)); // フォアエンド
  }
  // ストック
  if (s.type !== 'pistol') g.add(box(0.07, 0.1, 0.22, dark, 0, 0.03, 0.2));
  // サイト
  const top = 0.06 + H / 2;
  if (s.parts.sight === 'scope') {
    g.add(cyl(0.035, 0.24, dark, 0, top + 0.05, -L * 0.4));
    g.add(box(0.02, 0.04, 0.03, dark, 0, top + 0.015, -L * 0.3));
    g.add(box(0.02, 0.04, 0.03, dark, 0, top + 0.015, -L * 0.5));
    const lens = cyl(0.03, 0.005, glowMat(0x3355ff), 0, top + 0.05, -L * 0.4 + 0.12);
    g.add(lens);
  } else if (s.parts.sight === 'dot') {
    g.add(box(0.05, 0.045, 0.06, dark, 0, top + 0.022, -L * 0.3));
    g.add(box(0.012, 0.012, 0.004, glowMat(0xff3344), 0, top + 0.03, -L * 0.3 + 0.031));
  } else {
    g.add(box(0.012, 0.03, 0.012, dark, 0, top + 0.015, front + 0.02));
    g.add(box(0.04, 0.025, 0.012, dark, 0, top + 0.012, 0.0));
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.08, front - bl);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  g.userData.sightY = s.parts.sight === 'scope' ? top + 0.05 : top + 0.03;
  return g;
}

function buildSword(s) {
  const g = new THREE.Group();
  const bladeBase = { dagger: 0.36, katana: 0.92, longsword: 0.95, greatsword: 1.3 }[s.type];
  const widthBase = { dagger: 0.05, katana: 0.034, longsword: 0.06, greatsword: 0.13 }[s.type];
  const bl = bladeBase * ({ short: 0.75, std: 1, long: 1.28 }[s.parts.blade] || 1);
  const w = widthBase * ({ light: 0.8, std: 1, heavy: 1.35 }[s.parts.weight] || 1);
  const hl = ({ dagger: 0.11, katana: 0.24, longsword: 0.2, greatsword: 0.3 }[s.type]) * (s.parts.hilt === 'long' ? 1.6 : 1);

  // 刃（横から見た輪郭を押し出す）
  const shape = new THREE.Shape();
  const tipLen = s.type === 'katana' ? w * 2.5 : w * 1.4;
  shape.moveTo(0, -w / 2);
  if (s.type === 'katana') { // 片刃で少し反る
    shape.quadraticCurveTo(bl * 0.6, -w / 2 + 0.03, bl, w * 0.2 + 0.04);
    shape.lineTo(bl - tipLen, w / 2 + 0.03);
    shape.quadraticCurveTo(bl * 0.5, w / 2 + 0.02, 0, w / 2);
  } else {
    shape.lineTo(bl - tipLen, -w / 2);
    shape.lineTo(bl, 0);
    shape.lineTo(bl - tipLen, w / 2);
    shape.lineTo(0, w / 2);
  }
  shape.lineTo(0, -w / 2);
  const thick = s.type === 'greatsword' ? 0.03 : 0.016;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, -thick / 2);
  const blade = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xe8ecf2, metalness: 0.5, roughness: 0.25, emissive: 0x2a2e36 }));
  blade.rotation.y = Math.PI / 2; // +X → -Z
  blade.castShadow = true;
  const bladeRoot = new THREE.Group();
  bladeRoot.position.z = -hl / 2 - 0.02;
  bladeRoot.add(blade);
  // 刃の中央に光る溝
  const fuller = box(0.004, Math.max(0.008, w * 0.18), bl * 0.75, glowMat(s.color), 0, 0, -bl * 0.4);
  fuller.position.x = thick / 2 + 0.001;
  const fuller2 = fuller.clone(); fuller2.position.x = -fuller.position.x;
  bladeRoot.add(fuller, fuller2);
  g.add(bladeRoot);

  // 鍔
  const gw = (s.parts.hilt === 'wide' ? 0.34 : 0.2) * (s.type === 'greatsword' ? 1.3 : s.type === 'dagger' ? 0.6 : 1);
  if (s.type === 'katana') {
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(gw * 0.3, gw * 0.3, 0.015, 16), metal(0x2a2a30));
    tsuba.rotation.x = Math.PI / 2; tsuba.position.z = -hl / 2 - 0.01;
    g.add(tsuba);
  } else {
    g.add(box(0.035, gw, 0.035, metal(0x6a6f7c), 0, 0, -hl / 2 - 0.01));
    g.add(box(0.037, 0.02, 0.037, glowMat(s.color), 0, gw / 2, -hl / 2 - 0.01));
    g.add(box(0.037, 0.02, 0.037, glowMat(s.color), 0, -gw / 2, -hl / 2 - 0.01));
  }
  g.add(cyl(0.022, hl, metal(0x2b2420, 0.1, 0.9), 0, 0, 0)); // 柄
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), glowMat(s.color));
  pommel.position.z = hl / 2 + 0.015;
  g.add(pommel);

  const tip = new THREE.Object3D();
  tip.position.z = -hl / 2 - 0.02 - bl;
  g.add(tip);
  g.userData.tip = tip;
  g.userData.muzzle = tip;
  return g;
}

// エネルギーシールド：手首の発生装置と、ガード中だけ現れる半透明の六角形フィールド
// 原点が手首、フィールドは -Z 側に出る。userData.set(k, flash) で出具合（0〜1）と被弾の光を指定する
let hexTex = null;
function hexTexture() {
  if (hexTex) return hexTex;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = 'rgba(255,255,255,0.75)'; x.lineWidth = 2;
  const r = 16, w = r * Math.sqrt(3);
  for (let row = -1; row < 12; row++) for (let col = -1; col < 10; col++) {
    const cx = col * w + (row % 2 ? w / 2 : 0), cy = row * r * 1.5;
    x.beginPath();
    for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    x.closePath(); x.stroke();
  }
  // ふちを明るく
  const grd = x.createLinearGradient(0, 0, 0, 256);
  x.lineWidth = 10; x.strokeStyle = 'rgba(255,255,255,0.95)'; x.strokeRect(0, 0, 256, 256);
  hexTex = new THREE.CanvasTexture(c);
  hexTex.wrapS = hexTex.wrapT = THREE.RepeatWrapping;
  return hexTex;
}

function buildShieldMesh(type, color, firstPerson) {
  const fade = firstPerson ? 0.35 : 1; // 一人称では向こうが見えるよう薄く
  const g = new THREE.Group();
  const energy = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35);
  // 手首の発生装置
  const dev = new THREE.Group();
  dev.add(cyl(0.07, 0.12, metal(0x2f3238, 0.5, 0.4), 0, 0, 0));
  const core = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 8, 20), new THREE.MeshBasicMaterial({ color: energy }));
  core.position.z = -0.065;
  dev.add(core);
  g.add(dev);

  // フィールド
  const field = new THREE.Group();
  const fieldMat = new THREE.MeshBasicMaterial({ map: hexTexture(), color: energy, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  const edgeMat = new THREE.MeshBasicMaterial({ color: energy, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  if (type === 'tower') { // 少し湾曲した壁
    const R = 1.1, th = 0.9, H = 1.5;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 24, 1, true, Math.PI - th / 2, th), fieldMat);
    wall.position.set(0.3, 0.25, R - 0.25); // 体の中心側へ寄せる
    fieldMat.map = hexTexture().clone(); fieldMat.map.needsUpdate = true; fieldMat.map.repeat.set(1.4, 1.8);
    field.add(wall);
    for (const y of [-H / 2, H / 2]) { // 上下のふちの光る線
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.012, 6, 24, th), edgeMat);
      rim.rotation.set(Math.PI / 2, 0, Math.PI / 2 - th / 2 + Math.PI);
      rim.position.set(0.3, 0.25 + y, R - 0.25);
      field.add(rim);
    }
  } else { // 円形
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), fieldMat);
    disc.position.z = -0.14;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.47, 0.51, 48), edgeMat);
    ring.position.z = -0.141;
    field.add(disc, ring);
  }
  field.visible = false;
  g.add(field);
  g.userData.set = (k, flash) => {
    field.visible = k > 0.02;
    field.scale.setScalar(0.8 + 0.2 * k);
    fieldMat.opacity = Math.min(1, (0.55 * k + 0.45 * flash) * fade);
    edgeMat.opacity = Math.min(1, (0.85 * k + 0.15 * flash) * (firstPerson ? 0.6 : 1));
  };
  if (firstPerson) { dev.scale.setScalar(0.45); dev.position.set(0.05, -0.3, 0.05); } // 一人称では装置を小さく、フィールドの下へ
  dev.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ファイター（人型）。前方は -Z。当たり判定の円柱（半径0.42・高さ1.85）に収まる大きさ
// 関節：腰（torso）→ 肩（armR/armL）→ ひじ（elbow）→ 手（hand）、股関節（legs）→ ひざ（knees）
function buildFighterMesh(color) {
  const g = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.15, roughness: 0.85 });
  const plate = new THREE.MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.45, emissive: new THREE.Color(color).multiplyScalar(0.12) });
  const dark = new THREE.MeshStandardMaterial({ color: 0x232529, metalness: 0.3, roughness: 0.7 });
  const strap = new THREE.MeshStandardMaterial({ color: 0x4a4034, metalness: 0.1, roughness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x12151a, metalness: 0.7, roughness: 0.12 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.3) });
  // 縦向きの円柱（上の半径・下の半径・長さ）
  const limb = (rt, rb, len, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, 10), mat);
    m.position.set(x, y, z); return m;
  };
  const ball = (r, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), mat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m;
  };

  // 腰（ベルトとポーチ）
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  hips.add(box(0.34, 0.18, 0.22, suit));
  hips.add(box(0.37, 0.07, 0.25, strap, 0, 0.07, 0));
  for (const sx of [-1, 1]) hips.add(box(0.09, 0.1, 0.06, strap, sx * 0.12, 0.03, -0.14));
  hips.add(box(0.06, 0.16, 0.1, dark, 0.2, -0.02, 0.02));           // 右腰のホルスター
  g.add(hips);

  // 胴（腹・胸・防弾プレート・バックパック）。腰を中心に前傾できる
  const torso = new THREE.Group();
  torso.position.y = 1.04;
  torso.add(box(0.3, 0.2, 0.2, suit, 0, 0.1, 0));
  torso.add(box(0.4, 0.3, 0.24, suit, 0, 0.34, 0));
  torso.add(box(0.36, 0.25, 0.06, plate, 0, 0.35, -0.135));          // 胸のプレート
  torso.add(box(0.3, 0.05, 0.03, dark, 0, 0.26, -0.17));              // プレートの帯
  torso.add(box(0.3, 0.34, 0.13, strap, 0, 0.33, 0.185));             // バックパック
  torso.add(box(0.26, 0.08, 0.1, dark, 0, 0.12, 0.17));               // 背中の小物入れ
  torso.add(box(0.26, 0.06, 0.22, plate, 0, 0.5, 0));                 // えり
  torso.add(limb(0.05, 0.055, 0.08, suit, 0, 0.55, 0));               // 首
  g.add(torso);

  // 頭（ヘルメット・バイザー・耳当て）
  const head = new THREE.Group();
  head.position.y = 0.62;
  head.add(ball(0.135, plate, 0, 0.03, 0.01, 1, 0.92, 1.08));        // ヘルメット
  head.add(box(0.16, 0.1, 0.14, suit, 0, -0.06, -0.01));              // あご
  head.add(box(0.21, 0.075, 0.06, glass, 0, 0.0, -0.115));            // バイザー
  head.add(box(0.18, 0.012, 0.01, glow, 0, 0.0, -0.147));             // バイザーの光
  for (const sx of [-1, 1]) { const e = limb(0.04, 0.04, 0.04, dark, sx * 0.135, -0.01, 0); e.rotation.z = Math.PI / 2; head.add(e); }
  torso.add(head);

  // 腕：肩 → 上腕 → ひじ → 前腕 → 手袋（手の位置に武器や盾を付ける）
  const arms = [];
  for (const sx of [1, -1]) {
    const sh = new THREE.Group();
    sh.position.set(sx * 0.25, 0.44, 0);
    sh.add(ball(0.085, plate, sx * 0.02, 0.01, 0, 1.2, 0.8, 1.1));     // 肩当て
    sh.add(limb(0.058, 0.05, 0.28, suit, 0, -0.14, 0));
    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    elbow.add(ball(0.05, dark));
    elbow.add(limb(0.05, 0.042, 0.25, suit, 0, -0.125, 0));
    elbow.add(box(0.075, 0.09, 0.09, dark, 0, -0.29, 0));             // 手袋
    const hand = new THREE.Group();
    hand.position.y = -0.3;
    elbow.add(hand);
    sh.add(elbow);
    sh.userData.hand = hand; sh.userData.elbow = elbow;
    torso.add(sh);
    arms.push(sh);
  }

  // 脚：股関節 → 太もも → ひざ → すね → ブーツ
  const legs = [], knees = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.1, 0.93, 0);
    hip.add(limb(0.085, 0.068, 0.44, suit, 0, -0.22, 0));
    hip.add(box(0.05, 0.12, 0.1, strap, sx * 0.08, -0.16, -0.02));     // 太もものポーチ
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    knee.add(box(0.11, 0.1, 0.06, plate, 0, 0, -0.06));                // ひざ当て
    knee.add(limb(0.065, 0.05, 0.42, suit, 0, -0.21, 0));
    knee.add(box(0.12, 0.09, 0.26, dark, 0, -0.45, -0.04));            // ブーツ
    hip.add(knee);
    g.add(hip);
    legs.push(hip); knees.push(knee);
  }

  g.userData = { torso, head, hips, legs, knees, armR: arms[0], armL: arms[1] };
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// 頭上の名前とHPバー
function buildNameTag(name, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 30px system-ui, "Hiragino Sans", "Noto Sans JP", sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,.8)';
  x.strokeText(name, 128, 32);
  x.fillStyle = color; x.fillText(name, 128, 32);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }));
  label.scale.set(1.2, 0.3, 1);
  label.position.y = 0.22;
  const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, opacity: 0.6, transparent: true, depthWrite: false }));
  bg.scale.set(0.8, 0.07, 1);
  const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x6dff9c, depthWrite: false }));
  fill.center.set(0, 0.5);
  fill.position.x = -0.4;
  fill.scale.set(0.8, 0.07, 1);
  const tag = new THREE.Group();
  tag.add(label, bg, fill);
  tag.position.y = 2.15;
  tag.userData.fill = fill;
  return tag;
}

Object.assign(DA, { buildWeaponMesh, buildShieldMesh, buildFighterMesh, buildNameTag });
})(window.DA);
