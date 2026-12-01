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

// 盾：原点が持ち手、表面が -Z を向く
function buildShieldMesh(type, color) {
  const g = new THREE.Group();
  const face = metal(0x4a4e55, 0.4, 0.55), rimMat = metal(0x2a2c30, 0.5, 0.4), accent = glowMat(color);
  if (type === 'buckler') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 28), face);
    disc.rotation.x = Math.PI / 2; disc.position.z = -0.06;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 8, 28), rimMat);
    rim.position.z = -0.06;
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), accent);
    boss.scale.z = 0.6; boss.position.z = -0.09;
    g.add(disc, rim, boss);
  } else if (type === 'tower') {
    g.add(box(0.62, 1.0, 0.05, face, 0, 0.12, -0.07));
    g.add(box(0.66, 0.05, 0.07, rimMat, 0, 0.62, -0.07));
    g.add(box(0.66, 0.05, 0.07, rimMat, 0, -0.38, -0.07));
    g.add(box(0.05, 1.0, 0.07, rimMat, -0.33, 0.12, -0.07));
    g.add(box(0.05, 1.0, 0.07, rimMat, 0.33, 0.12, -0.07));
    g.add(box(0.06, 0.8, 0.02, accent, 0, 0.1, -0.1));          // 縦の帯
    g.add(box(0.3, 0.03, 0.02, new THREE.MeshBasicMaterial({ color: 0x0b0c0d }), 0, 0.5, -0.1)); // のぞき窓
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ファイター（人型）。前方は -Z
function buildFighterMesh(color) {
  const g = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color: 0x33363b, metalness: 0.2, roughness: 0.8 });
  const plate = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.4, emissive: new THREE.Color(color).multiplyScalar(0.15) });
  const visor = new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.15, metalness: 0.6 });

  const torso = box(0.52, 0.66, 0.3, suit, 0, 1.17, 0);
  torso.add(box(0.54, 0.22, 0.32, plate, 0, 0.18, 0));
  const head = new THREE.Group();
  head.position.set(0, 1.62, 0);
  head.add(box(0.3, 0.3, 0.3, plate, 0, 0.08, 0));
  head.add(box(0.24, 0.06, 0.02, visor, 0, 0.1, -0.155));
  g.add(torso, head);

  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.14, 0.84, 0);
    hip.add(box(0.19, 0.84, 0.22, suit, 0, -0.42, 0));
    hip.add(box(0.2, 0.08, 0.24, plate, 0, -0.8, -0.01));
    g.add(hip);
    legs.push(hip);
  }
  const arms = [];
  for (const sx of [1, -1]) {
    const sh = new THREE.Group();
    sh.position.set(sx * 0.35, 1.42, 0);
    sh.add(box(0.15, 0.58, 0.15, suit, 0, -0.29, 0));
    sh.add(box(0.18, 0.16, 0.18, plate, 0, -0.02, 0));
    const hand = new THREE.Group();
    hand.position.set(0, -0.58, 0);
    sh.add(hand);
    sh.userData.hand = hand;
    g.add(sh);
    arms.push(sh);
  }
  g.userData = { torso, head, legs, armR: arms[0], armL: arms[1] };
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
