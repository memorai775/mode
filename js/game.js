// ゲーム本体：描画、戦闘の判定、試合の進行、プレイヤー入力
(function (DA) {
'use strict';

const F = DA.FIGHTER;
const BOT_NAMES = ['ジン', 'カエデ', 'ロウ', 'ミラ', 'ソウ', 'レン', 'ハク', 'ユキ'];
const BOT_COLORS = ['#b8504a', '#c69a3e', '#6f9a5e', '#8a78ae', '#c47a3c', '#a8607a', '#4f8f86', '#7a86a8'];
const BASE_FOV = 75;

// ---------- 描画の準備 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
// 昼の空（上は青、地平線は白っぽいグラデーション）
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x5d7894) }, bottom: { value: new THREE.Color(0xd6d3c8) } },
  vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 p; void main(){ float h = clamp(p.y * 1.6 + 0.05, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h, 0.7)), 1.0); }',
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 24, 12), skyMat);
scene.add(sky);
scene.background = new THREE.Color(0xd6d3c8);
scene.fog = new THREE.Fog(0xc9c7bd, 50, 190);
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.03, 500);
camera.rotation.order = 'YXZ';
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xc8d2dc, 0x4e4a42, 0.6));
const sun = new THREE.DirectionalLight(0xffd9a8, 1.1);
sun.position.set(40, 22, 12); // 夕方寄りの低い日差しで長い影
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 160 });
scene.add(sun, sun.target);
const SUN_OFFSET = new THREE.Vector3(40, 22, 12).normalize().multiplyScalar(70);
// 広いマップでも影がくっきりするよう、影の範囲をプレイヤーの周りに追従させる
function followSun(x, z) { sun.target.position.set(x, 0, z); sun.position.set(x + SUN_OFFSET.x, SUN_OFFSET.y, z + SUN_OFFSET.z); }
followSun(0, 0);

let world = DA.createWorld(scene, renderer, 'standard');
// ボット戦は標準のマップ、オンライン対戦は遮蔽物の多いマップ（サーバーと同じ形）
function useMap(variant) {
  if (world.variant === variant) return;
  world.dispose();
  world = DA.createWorld(scene, renderer, variant);
}

// ---------- 効果音（WebAudio で合成） ----------
let ac = null;
function ensureAudio() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {} }
  if (ac && ac.state === 'suspended') ac.resume();
}
function tone(freq, dur, type = 'square', vol = 0.15, slide = 0, delay = 0) {
  if (!ac || vol < 0.004) return;
  const t0 = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + dur);
}
function noise(dur, vol = 0.2, freq = 1200, delay = 0) {
  if (!ac || vol < 0.004) return;
  const t0 = ac.currentTime + delay;
  const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  g.gain.value = vol;
  src.connect(f).connect(g).connect(ac.destination); src.start(t0);
}
// プレイヤーからの距離で音量を下げる
const volAt = pos => player ? Math.max(0, 1 - pos.distanceTo(player.pos) / 45) : 1;
const sfx = {
  gun(w, v) {
    if (w.type === 'sniper') { noise(0.35, 0.35 * v, 700); tone(160, 0.3, 'sawtooth', 0.12 * v, 0.3); }
    else if (w.type === 'shotgun') { noise(0.3, 0.4 * v, 500); tone(110, 0.2, 'square', 0.1 * v, 0.4); }
    else noise(0.09, (w.type === 'rifle' ? 0.22 : 0.28) * v, 1600);
  },
  swing(w, v) { noise(0.16 + w.swing * 0.1, 0.18 * v, 2600 - w.swing * 1200); },
  clash(v) { tone(1800, 0.25, 'triangle', 0.12 * v, 0.6); tone(2400, 0.2, 'sine', 0.08 * v, 0.7); },
  parry() { tone(1400, 0.4, 'triangle', 0.18, 1.5); tone(2100, 0.35, 'sine', 0.12, 1.3, 0.03); },
  flesh(v) { noise(0.08, 0.25 * v, 400); },
  hitmark() { tone(1100, 0.05, 'square', 0.06, 1.3); },
  kill() { tone(700, 0.08, 'square', 0.1); tone(1050, 0.12, 'square', 0.1, 1, 0.07); },
  hurt() { tone(130, 0.2, 'square', 0.15, 0.5); },
  reload(v) { tone(320, 0.05, 'square', 0.07 * v); tone(520, 0.05, 'square', 0.07 * v, 1, 0.5); },
  switchW() { tone(260, 0.06, 'triangle', 0.08); },
  death() { tone(300, 0.6, 'sawtooth', 0.12, 0.25); },
  dash(v) { noise(0.3, 0.3 * v, 900); tone(220, 0.25, 'sawtooth', 0.06 * v, 2.2); },
  leap(v) { noise(0.25, 0.22 * v, 700); tone(160, 0.25, 'triangle', 0.08 * v, 2.5); },
  shieldHit(v) { tone(1200, 0.16, 'sine', 0.08 * v, 0.55); noise(0.06, 0.12 * v, 4000); },
  wave(v) { noise(0.35, 0.22 * v, 3000); tone(600, 0.3, 'triangle', 0.06 * v, 0.5); },
  skillReady() { tone(880, 0.06, 'triangle', 0.05); },
};

// ---------- HUD ----------
const $ = id => document.getElementById(id);
const ui = {
  hud: $('hud'), hp: $('hp'), hpfill: $('hpfill'), weapon: $('wname'), ammo: $('ammoNum'), ammoMax: $('ammoMax'), ammoHint: $('ammoHint'),
  slots: $('slots'), score: $('scoreTop'), feed: $('feed'), msg: $('msg'), dmg: $('dmg'), cross: $('crosshair'), hitmark: $('hitmark'),
  scope: $('scope'), reticle: $('reticle'), skills: $('skills'), ptbar: $('ptbar'), ptmark: $('ptmark'), board: $('board'), death: $('death'), pause: $('pause'), result: $('result'), guardHint: $('guardHint'),
};

// ---------- エフェクト ----------
const effects = []; // {obj, life, max, update(fx,dt)}
function addFx(obj, life, update) { scene.add(obj); effects.push({ obj, life, max: life, update }); }
const pGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
function burst(pos, color, n, power = 8) {
  const mat = new THREE.MeshBasicMaterial({ color });
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(pGeo, mat);
    m.position.copy(pos);
    const v = new THREE.Vector3((Math.random() - 0.5) * power, Math.random() * power * 0.8, (Math.random() - 0.5) * power);
    addFx(m, 0.4 + Math.random() * 0.5, (fx, dt) => {
      v.y -= 15 * dt; fx.obj.position.addScaledVector(v, dt);
      if (fx.obj.position.y < 0.04) { fx.obj.position.y = 0.04; v.multiplyScalar(0.5); v.y *= -0.4; }
    });
  }
}
function slashFx(f) {
  const w = f.weapon;
  const spin = f.swingKind === 'spin';
  const arc = spin ? Math.PI * 2 : THREE.MathUtils.degToRad(w.arc);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(w.reach * 0.35, w.reach * (spin ? 1.15 : 1), spin ? 48 : 24, 1, Math.PI / 2 - arc / 2, arc),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  const tilt = new THREE.Group();
  tilt.rotation.z = spin ? 0 : (f.swingCount % 2 ? 1 : -1) * 0.45;
  tilt.add(ring);
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  g.rotation.set(f.pitch * 0.5, f.yaw, 0);
  g.position.set(f.pos.x, f.pos.y + 1.3, f.pos.z);
  g.add(tilt);
  addFx(g, spin ? 0.35 : 0.22, fx => {
    const k = fx.life / fx.max;
    ring.material.opacity = (spin ? 0.5 : 0.35) * k;
    if (spin) ring.rotation.z += 0.25;
    g.scale.setScalar(1 + (1 - k) * 0.15);
    if (fx.life <= 0) ring.geometry.dispose();
  });
}

// 突進の残像：通り道に薄い帯を残す
function dashTrail(f) {
  const S = f.weapon.skills.dash;
  const geo = new THREE.PlaneGeometry(0.9, S.dist);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  const g = new THREE.Group();
  g.add(m);
  g.rotation.y = f.yaw;
  g.position.set(f.pos.x, f.pos.y + 0.05, f.pos.z);
  m.position.z = -S.dist / 2;
  addFx(g, 0.45, fx => { m.material.opacity = 0.25 * fx.life / fx.max; if (fx.life <= 0) geo.dispose(); });
}

// ---------- 弾 ----------
const projectiles = [];
const tracerGeo = new THREE.BoxGeometry(0.03, 0.03, 1);
function spawnProjectile(owner, origin, dir, w, visualFrom) {
  const mesh = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.85 }));
  const len = Math.min(3, w.speed / 60);
  mesh.scale.z = len;
  scene.add(mesh);
  projectiles.push({ owner, pos: origin.clone(), vel: dir.clone().multiplyScalar(w.speed), life: w.range / w.speed, w, mesh, len,
    speed: w.speed, dmg: w.dmg, radius: F.RADIUS * 0.9, vis: visualFrom ? visualFrom.clone().sub(origin) : new THREE.Vector3() });
}
// 飛ぶ斬撃：三日月形の刃が飛ぶ。当たり判定は幅広
const waveGeo = new THREE.RingGeometry(0.55, 0.85, 20, 1, 0, Math.PI);
function spawnWave(owner) {
  const w = owner.weapon, S = w.skills.wave;
  const dir = owner.forward(new THREE.Vector3());
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
  const inner = new THREE.Mesh(waveGeo, mat);
  inner.rotation.z = (owner.swingCount % 2 ? 1 : -1) * 0.4 - Math.PI / 2;
  const edge = new THREE.Mesh(waveGeo, new THREE.MeshBasicMaterial({ color: w.color, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
  edge.scale.setScalar(1.15); edge.rotation.copy(inner.rotation);
  const mesh = new THREE.Group();
  mesh.add(inner, edge);
  mesh.scale.setScalar(w.reach / 2.2);
  scene.add(mesh);
  const origin = new THREE.Vector3(owner.pos.x, owner.pos.y + 1.25, owner.pos.z).addScaledVector(dir, 0.6);
  projectiles.push({ owner, pos: origin, vel: dir.multiplyScalar(S.speed), life: S.range / S.speed, w, mesh, len: 0,
    speed: S.speed, dmg: w.dmg * S.dmgMul, radius: 0.9, wave: true, vis: new THREE.Vector3() });
}

// ---------- ファイター ----------
let fighters = [];
let player = null;
let settings = null;
const match = { running: false, paused: false, over: false, killTarget: 15, time: 0, teams: false, mode: 'dm', pg: null };
// チーム戦：0 = 青、1 = 赤
const TEAMS = [{ name: '青', color: '#4f86c6' }, { name: '赤', color: '#c0504a' }];
const isAlly = (a, b) => match.teams && a !== b && a.team === b.team;

// ---------- 練習場（試し打ち）の的 ----------
// move: none（動かない）／ side（左右）／ fwd（前後）／ jump（一定間隔で跳ねる）。guard: cycle（一定間隔でガード）／ always
const RS = DA.RANGE_START;
const DUMMIES = [
  { name: '静止 5m', x: -4, d: 5 },
  { name: '静止 15m', x: -2, d: 15 },
  { name: '静止 30m', x: 0, d: 30 },
  { name: '静止 50m', x: 2, d: 50 },
  { name: '左右 15m', x: 8, d: 15, move: 'side', amp: 4, period: 3 },
  { name: '左右・速い 25m', x: 10, d: 25, move: 'side', amp: 5, period: 1.6 },
  { name: '前後 13〜27m', x: 16, d: 20, move: 'fwd', amp: 7, period: 5 },
  { name: '跳ねる 20m', x: -10, d: 20, move: 'jump', period: 2 },
  { name: 'ガードする剣士 8m', x: -8, d: 8, guard: 'cycle', weapons: ['katana', 'longsword'] },
  { name: 'シールド 12m', x: 10, d: 12, guard: 'always', shield: 'tower' },
];
const practice = { on: false, hits: [], kills: 0, last: null };
function makeDummies() {
  return DUMMIES.map((d, i) => {
    const f = new DA.Fighter({ id: 100 + i, name: d.name, color: '#9a968a', shield: d.shield,
      loadout: (d.weapons || ['pistol', 'katana']).map(t => DA.makeConfig(t, '#6c7480')) });
    f.isDummy = true; f.spec = d; f.home = new THREE.Vector3(d.x, 0, RS.z - d.d); f.phase = i * 0.37;
    return f;
  });
}
function updateDummy(f, dt) {
  const d = f.spec;
  if (!f.alive) { f.respawnT -= dt; if (f.respawnT <= 0) respawn(f); return; }
  const t = match.time + f.phase, w = Math.PI * 2 / (d.period || 1);
  const prev = f.pos.clone();
  f.pos.copy(f.home);
  if (d.move === 'side') f.pos.x += Math.sin(t * w) * d.amp;
  if (d.move === 'fwd') f.pos.z += Math.sin(t * w) * d.amp;
  if (d.move === 'jump') { const ph = t % d.period, v = Math.sqrt(2 * 20 * 2.2), air = 2 * v / 20; f.pos.y = ph < air ? v * ph - 10 * ph * ph : 0; }
  f.vel.copy(f.pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
  f.walkT += dt * Math.hypot(f.vel.x, f.vel.z) * 1.6;
  if (player) f.yaw = Math.atan2(-(player.pos.x - f.pos.x), -(player.pos.z - f.pos.z)); // いつもこちらを向く
  if (d.guard === 'always') { f.guard = true; f.guardT = 1; }
  else if (d.guard === 'cycle') { f.slot = 0; const g = t % 3; f.guard = g < 1.5; f.guardT = g; }
  f.invulnT = 0;
  f.regenT += dt;
  if (f.regenT > 3) f.hp = F.MAX_HP; // 3秒当てなければ体力が戻る
}
// 当てたダメージを数字で浮かべる
function damageNumber(point, amount, head, blocked) {
  const c = document.createElement('canvas'); c.width = 160; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 46px "Barlow Condensed", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const text = blocked ? `${amount} ガード` : String(amount);
  x.lineWidth = 7; x.strokeStyle = 'rgba(0,0,0,.75)'; x.strokeText(text, 80, 32);
  x.fillStyle = blocked ? '#8cc8ff' : head ? '#ffd166' : '#ffffff'; x.fillText(text, 80, 32);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  sp.scale.set(1.6, 0.64, 1);
  sp.position.copy(point).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.3, 0));
  sp.renderOrder = 10;
  addFx(sp, 0.9, fx => { sp.position.y += 0.012; sp.material.opacity = Math.min(1, fx.life / fx.max * 2); if (fx.life <= 0) { sp.material.map.dispose(); sp.material.dispose(); } });
}
const teamScore = team => fighters.filter(f => f.team === team).reduce((s, f) => s + f.kills, 0);

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

function makeFighterView(f) {
  const mesh = DA.buildFighterMesh(f.color);
  scene.add(mesh);
  f.view = { mesh, weapons: f.weapons.map(w => DA.buildWeaponMesh(w)), tag: null, flash: 0 };
  f.view.weapons.forEach(wm => { wm.rotation.x = -Math.PI / 2; wm.visible = false; mesh.userData.armR.userData.hand.add(wm); });
  if (f.shield) {
    const sm = DA.buildShieldMesh(f.shieldType, f.color);
    sm.rotation.x = -Math.PI / 2; // 腕の向きに合わせる
    sm.position.y = 0.05;
    f.view.shieldK = 0; f.view.shieldFlash = 0;
    mesh.userData.armL.userData.hand.add(sm);
    f.view.shield = sm;
  }
  if (f !== player) {
    f.view.tag = DA.buildNameTag(f.name, f.color);
    scene.add(f.view.tag);
  } else mesh.visible = false;
}
function removeFighterView(f) {
  if (!f.view) return;
  scene.remove(f.view.mesh);
  if (f.view.tag) scene.remove(f.view.tag);
}

// 三人称の見た目（ボット）
function poseFighter(f, dt) {
  const v = f.view, m = v.mesh, u = m.userData;
  m.visible = f.alive && f !== player;
  if (v.tag) v.tag.visible = f.alive;
  if (!m.visible) return;
  m.position.copy(f.pos);
  m.rotation.y = f.yaw;
  const sp = Math.hypot(f.vel.x, f.vel.z), run = Math.min(1, sp / 6);
  // 脚：股関節を前後に振り、ひざは後ろへ振るときに曲げる。空中ではひざを引き寄せる
  const air = f.onGround === false && Math.abs(f.vel.y) > 0.5;
  for (let i = 0; i < 2; i++) {
    const ph = f.walkT + (i ? Math.PI : 0);
    u.legs[i].rotation.x = air ? 0.35 : Math.sin(ph) * run * 0.75;
    u.knees[i].rotation.x = air ? -0.9 : -(0.08 + run * (0.25 + 0.7 * Math.max(0, -Math.cos(ph))));
  }
  // 胴：走ると前傾し、上下に揺れる。止まっているときは呼吸でわずかに動く
  const breathe = Math.sin(match.time * 2.2 + f.id) * 0.006;
  const bob = Math.abs(Math.sin(f.walkT)) * 0.035 * run;
  u.torso.position.y = 1.04 + bob + breathe;
  u.hips.position.y = 0.95 + bob * 0.6;
  u.torso.rotation.x = -0.18 * run * (sp > 7 ? 1.4 : 1);
  u.head.rotation.x = f.pitch * 0.6 + 0.18 * run;
  v.weapons.forEach((wm, i) => wm.visible = i === f.slot);
  const w = f.weapon, arm = u.armR, armL = u.armL;
  arm.rotation.set(0, 0, 0); armL.rotation.set(0, 0, 0);
  const bend = (a, e) => { a.userData.elbow.rotation.x = e; a.userData.hand.rotation.x = -e; };
  bend(arm, 0.25); bend(armL, 0.3);
  const wm = v.weapons[f.slot];
  wm.rotation.set(-Math.PI / 2, 0, 0);
  if (w.kind === 'gun') {
    arm.rotation.x = Math.PI / 2 + f.pitch - f.recoil * 0.15;
    armL.rotation.x = Math.PI / 2 + f.pitch; armL.rotation.y = -0.5;
  } else if (f.guard) {
    arm.rotation.set(Math.PI / 2 + 0.3, 0, -0.2);
    wm.rotation.set(-Math.PI / 2, 0, 0); wm.rotateY(Math.PI / 2); wm.rotateX(0.4);
    armL.rotation.set(Math.PI / 2, -0.4, 0);
  } else if (f.dashT > 0) {
    arm.rotation.set(Math.PI / 2, 0, 0);
    armL.rotation.x = 0.6;
  } else if (f.swingT >= 0) {
    const k = f.swingFrac, hit = F.SWING_HIT;
    const side = f.swingCount % 2 ? 1 : -1;
    let a;
    if (k < hit * 0.8) a = -(k / (hit * 0.8));              // 振りかぶる
    else if (k < hit + 0.15) a = -1 + 2 * ((k - hit * 0.8) / (hit * 0.2 + 0.15)); // 斬る
    else a = 1 - (k - hit - 0.15) / (1 - hit - 0.15);       // 戻す
    arm.rotation.set(Math.PI / 2 + 0.6 - Math.abs(a) * 0.3, a * 1.2 * side, 0);
    wm.rotateX(0.3);
  } else {
    arm.rotation.x = 0.9; // 剣を前に構える
    wm.rotateX(0.9);
    armL.rotation.x = 0.4;
  }
  if (f.shield && v.shield) {
    v.shieldK = lerp(v.shieldK, f.guard ? 1 : 0, Math.min(1, dt * 14));
    v.shieldFlash = Math.max(0, v.shieldFlash - dt * 4);
    v.shield.userData.set(v.shieldK, v.shieldFlash);
    if (f.guard) armL.rotation.set(Math.PI / 2 + f.pitch * 0.5, 0.35, 0); // 盾を正面に
    else if (w.kind !== 'gun') armL.rotation.set(0.5, 0, -0.15);
  }
  // 前傾しても狙う向きが変わらないよう、腕の角度から胴の傾きを差し引く
  arm.rotation.x -= u.torso.rotation.x; armL.rotation.x -= u.torso.rotation.x;
  if (v.tag) {
    v.tag.position.set(f.pos.x, f.pos.y + 2.15, f.pos.z);
    v.tag.quaternion.copy(camera.quaternion);
    v.tag.userData.fill.scale.x = 0.8 * Math.max(0, f.hp / F.MAX_HP);
    v.tag.userData.fill.material.color.set(f.hp > 50 ? 0x6dff9c : f.hp > 25 ? 0xffd166 : 0xff5470);
  }
}

// ---------- 一人称の武器（ビューモデル） ----------
const viewRoot = new THREE.Group();
camera.add(viewRoot);
let viewModels = [];
const vmFlash = new THREE.PointLight(0xffd27a, 0, 6);
viewRoot.add(vmFlash);
const flashMesh = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
flashMesh.visible = false;
let shieldVM = null;
function buildViewModels() {
  viewModels.forEach(m => viewRoot.remove(m));
  if (shieldVM) { viewRoot.remove(shieldVM); shieldVM = null; }
  if (player.shield) {
    shieldVM = DA.buildShieldMesh(player.shieldType, player.color, true);
    shieldVM.traverse(o => { if (o.isMesh) o.castShadow = false; });
    viewRoot.add(shieldVM);
  }
  viewModels = player.weapons.map(w => {
    const m = DA.buildWeaponMesh(w);
    if (w.kind === 'gun') m.scale.setScalar(0.75);
    m.traverse(o => { if (o.isMesh) { o.castShadow = false; } });
    m.visible = false;
    viewRoot.add(m);
    return m;
  });
}
let bobT = 0, swayX = 0, swayY = 0;
const lerp = THREE.MathUtils.lerp;
function poseViewModel(dt) {
  const f = player, w = f.weapon, m = viewModels[f.slot];
  viewModels.forEach((vm, i) => vm.visible = i === f.slot && f.alive);
  if (!m) return;
  const sp = Math.hypot(f.vel.x, f.vel.z);
  if (f.onGround) bobT += dt * sp * 1.4;
  const bob = Math.sin(bobT) * 0.012 * Math.min(1, sp / 6);
  swayX = lerp(swayX, 0, Math.min(1, dt * 8)); swayY = lerp(swayY, 0, Math.min(1, dt * 8));
  const sw = Math.max(0, f.switchT) / 0.35; // 持ち替え中は下から出てくる
  let px, py, pz, rx = 0, ry = 0, rz = 0;
  if (w.kind === 'gun') {
    const ads = f.aiming ? 1 : 0;
    m.userData.ads = lerp(m.userData.ads || 0, ads, Math.min(1, dt * 14));
    const a = m.userData.ads;
    px = lerp(0.2, 0, a); py = lerp(-0.19, -m.userData.sightY * 0.75 - 0.075, a); pz = lerp(-0.4, -0.34, a);
    pz += f.recoil * 0.05; rx = f.recoil * 0.08;
    if (f.reloadT > 0) { const k = Math.sin((1 - f.reloadT / w.reload) * Math.PI); py -= k * 0.15; rx -= k * 0.7; rz = k * 0.3; }
    m.visible = m.visible && !(a > 0.9 && w.zoom >= 3);
    const s = w.zoom >= 3 && a > 0.9;
    ui.scope.style.opacity = s ? 1 : 0;
  } else {
    ui.scope.style.opacity = 0;
    // 待機：右下で剣先を斜め上に
    px = 0.32; py = -0.34; pz = -0.5; rx = 0.9; ry = 0.15; rz = -0.35;
    if (f.guard) { px = 0.12; py = -0.2; pz = -0.65; rx = 0.35; ry = 1.25; rz = 0.25; }
    else if (f.dashT > 0) { px = 0.12; py = -0.24; pz = -0.8; rx = 0.05; ry = 0.05; rz = -0.6; } // 突き
    else if (f.swingT >= 0 && f.swingKind === 'spin') { // 右から左へ大きく一周
      const k = f.swingFrac;
      px = Math.cos(k * Math.PI * 2) * 0.35; py = -0.3; pz = -0.55; rx = 0.25; ry = 1.4 - k * 2.8; rz = 0.9;
    }
    else if (f.swingT >= 0) {
      const k = f.swingFrac, hit = F.SWING_HIT;
      const side = f.swingCount % 2 ? 1 : -1; // 右から左、左から右と交互に斬る
      if (k < hit) { // 振りかぶる
        const a = k / hit;
        px = lerp(0.32, 0.45 * side, a); py = lerp(-0.34, -0.05, a); rx = lerp(0.9, 1.3, a); ry = lerp(0.15, -0.9 * side, a); rz = lerp(-0.35, -0.9 * side, a);
      } else if (k < hit + 0.18) { // 斬り抜ける
        const a = (k - hit) / 0.18;
        px = lerp(0.45 * side, -0.45 * side, a); py = lerp(-0.05, -0.35, a); pz = -0.6;
        rx = lerp(1.3, 0.1, a); ry = lerp(-0.9 * side, 1.3 * side, a); rz = lerp(-0.9 * side, 0.6 * side, a);
      } else { // 戻す
        const a = (k - hit - 0.18) / (1 - hit - 0.18);
        px = lerp(-0.45 * side, 0.32, a); py = lerp(-0.35, -0.34, a); pz = lerp(-0.6, -0.5, a);
        rx = lerp(0.1, 0.9, a); ry = lerp(1.3 * side, 0.15, a); rz = lerp(0.6 * side, -0.35, a);
      }
    }
  }
  m.rotation.order = 'YXZ';
  m.position.set(px + swayX, py + bob - sw * 0.4, pz);
  m.rotation.set(rx + swayY, ry, rz);

  // エネルギーシールド：ふだんは左下に手首の装置だけ。構えると前にフィールドが広がる
  if (shieldVM) {
    const tower = player.shieldType === 'tower';
    const k = shieldVM.userData.k = lerp(shieldVM.userData.k || 0, f.guard ? 1 : 0, Math.min(1, dt * 16));
    player.view.shieldFlash = Math.max(0, (player.view.shieldFlash || 0) - dt * 4);
    shieldVM.visible = f.alive && !(f.aiming && w.zoom >= 3);
    if (tower) shieldVM.position.set(lerp(-0.34, -0.3, k), lerp(-0.4, -0.35, k), lerp(-0.42, -0.5, k));
    else shieldVM.position.set(lerp(-0.34, -0.16, k), lerp(-0.4, -0.16, k), lerp(-0.42, -0.36, k));
    shieldVM.rotation.set(0, lerp(0.4, tower ? 0 : 0.2, k), 0);
    shieldVM.userData.set(k, player.view.shieldFlash);
  }

  // 銃口の光
  const muzzle = m.userData.muzzle;
  if (player.view.flash > 0 && w.kind === 'gun') {
    muzzle.getWorldPosition(_v); viewRoot.worldToLocal(_v);
    vmFlash.position.copy(_v); vmFlash.intensity = 3;
    flashMesh.position.copy(_v); flashMesh.visible = true;
    if (!flashMesh.parent) viewRoot.add(flashMesh);
  } else { vmFlash.intensity = 0; flashMesh.visible = false; }
  player.view.flash -= dt;
}

// ---------- 戦闘の判定 ----------
const hooks = {
  get world() { return world; },
  get fighters() { return fighters; },
  get teams() { return match.teams; },
  get pointGoal() { return activePoint(); },
  onSwitch(f) { if (f === player) { sfx.switchW(); updateSlots(); } },
  onReload(f) { sfx.reload(volAt(f.pos)); if (f === player) netSend('reload', {}); },
  onSwing(f) { sfx.swing(f.weapon, volAt(f.pos)); slashFx(f); if (f === player) netSend('swing', { k: f.swingKind, c: f.swingCount, dur: r3(f.swingDur) }); },
  fireGun(f) {
    const w = f.weapon;
    const eye = _v.set(f.pos.x, f.eyeY, f.pos.z).clone();
    const fwd = f.forward(new THREE.Vector3());
    const right = new THREE.Vector3(Math.cos(f.yaw), 0, -Math.sin(f.yaw));
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const spread = f.spreadNow();
    let from = null;
    if (f === player) { // 弾の見た目は銃口から
      const vm = viewModels[f.slot];
      if (vm) { vm.updateMatrixWorld(true); from = vm.userData.muzzle.getWorldPosition(new THREE.Vector3()); }
    } else if (f.view) {
      f.view.mesh.updateMatrixWorld(true);
      from = f.view.weapons[f.slot].userData.muzzle.getWorldPosition(new THREE.Vector3());
    }
    const dirs = [];
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
      const dir = fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      spawnProjectile(f, eye, dir, w, from);
      dirs.push([r3(dir.x), r3(dir.y), r3(dir.z)]);
    }
    if (f === player) netSend('fire', { o: [r3(eye.x), r3(eye.y), r3(eye.z)], d: dirs });
    if (f.view) f.view.flash = 0.05;
    sfx.gun(w, f === player ? 1 : volAt(f.pos) * 0.8);
  },
  onSkill(f, sk) {
    const v = volAt(f.pos);
    if (f === player) netSend('skill', { sk });
    if (sk === 'dash') { sfx.dash(v); if (f === player) fovKick = 14; dashTrail(f); }
    if (sk === 'leap') { sfx.leap(v); if (f === player) fovKick = 5; burst(new THREE.Vector3(f.pos.x, f.pos.y + 0.1, f.pos.z), 0xb8b4a8, 10, 4); }
  },
  launchWave(f) { spawnWave(f); sfx.wave(volAt(f.pos)); if (f === player) netSend('wave', {}); },
  // 突進中：体の前1.6m以内の敵を一度ずつ斬る
  dashStrike(f) {
    const w = f.weapon;
    if (!w.skills || online.on) return; // 対人戦の当たりはサーバーが判定する
    const S = w.skills.dash;
    for (const t of fighters) {
      if (t === f || !t.alive || f.dashHits.has(t) || isAlly(t, f)) continue;
      const dx = t.pos.x - f.pos.x, dz = t.pos.z - f.pos.z, dist = Math.hypot(dx, dz);
      if (dist > 1.7 || Math.abs(t.pos.y - f.pos.y) > 1.6) continue;
      f.dashHits.add(t);
      const res = damage(t, w.dmg * S.dmgMul, f, { melee: true, point: new THREE.Vector3(t.pos.x, t.pos.y + 1.2, t.pos.z) });
      if (res === 'parry') { f.dashT = 0; f.vel.x *= -0.3; f.vel.z *= -0.3; return; }
      t.vel.x += f.dashDir.x * 6; t.vel.z += f.dashDir.z * 6;
      if (f === player) shake = 0.15;
    }
  },
  meleeStrike(f) {
    if (online.on) return; // 対人戦の当たりはサーバーが判定する
    const w = f.weapon;
    const spin = f.swingKind === 'spin';
    const dmg = w.dmg * (spin ? w.skills.spin.dmgMul : 1);
    const fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw);
    let hitAny = false;
    for (const t of fighters) {
      if (t === f || !t.alive || isAlly(t, f)) continue;
      const dx = t.pos.x - f.pos.x, dz = t.pos.z - f.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist - F.RADIUS > w.reach * (spin ? 1.15 : 1) || Math.abs(t.pos.y - f.pos.y) > 1.6) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / Math.max(0.01, dist))));
      if (!spin && dist > 0.9 && THREE.MathUtils.radToDeg(ang) > w.arc / 2 + 10) continue;
      if (world.segHit(f.pos.x, f.pos.y + 1.3, f.pos.z, t.pos.x, t.pos.y + 1.2, t.pos.z) != null) continue;
      const res = damage(t, dmg, f, { melee: true, point: new THREE.Vector3(t.pos.x - dx / dist * 0.3, t.pos.y + 1.2, t.pos.z - dz / dist * 0.3) });
      if (res !== 'parry') { // ノックバック
        t.vel.x += (dx / Math.max(dist, 0.01)) * (3 + w.dmg / 15);
        t.vel.z += (dz / Math.max(dist, 0.01)) * (3 + w.dmg / 15);
      }
      hitAny = true;
    }
    if (hitAny && f === player) shake = 0.12;
  },
};

// ガード判定つきのダメージ処理
function damage(t, amount, attacker, opts) {
  if (!t.alive || t.invulnT > 0 || isAlly(t, attacker)) return 'none';
  const point = opts.point || new THREE.Vector3(t.pos.x, t.pos.y + 1.2, t.pos.z);
  if (online.on) return 'none'; // 対人戦ではダメージはサーバーが決める
  if (t.guard) {
    const dx = attacker.pos.x - t.pos.x, dz = attacker.pos.z - t.pos.z;
    const dl = Math.max(0.01, Math.hypot(dx, dz));
    const facing = (dx * -Math.sin(t.yaw) + dz * -Math.cos(t.yaw)) / dl;
    if (facing > t.guardArc) { // 正面からの攻撃（盾があると広く守れる）
      if (opts.melee && t.parrying) { // パリィ：ダメージなしで相手がよろめく
        attacker.staggerT = 0.9; attacker.swingT = -1;
        burst(point, 0xffffff, 18, 6); burst(point, t.weapon.color, 10, 5);
        if (t === player) shake = 0.1;
        sfx.parry();
        if (t === player) flashMsg('パリィ！', 0.7);
        if (attacker === player) flashMsg('弾かれた！', 0.7);
        if (practice.on && attacker === player) damageNumber(point, 0, false, true);
        return 'parry';
      }
      amount *= 1 - t.guardReduce(opts.melee ? 'melee' : opts.wave ? 'wave' : 'bullet');
      opts.blocked = true;
      burst(point, 0xffe9a8, 8, 5);
      if (t.shield) { sfx.shieldHit(volAt(t.pos)); if (t.view) t.view.shieldFlash = 1; } else sfx.clash(volAt(t.pos));
      t.vel.x -= dx / dl * 2; t.vel.z -= dz / dl * 2;
    }
  }
  amount = Math.round(amount);
  t.hp -= amount;
  t.regenT = 0;
  if (amount > 0) { burst(point, 0xff4466, opts.melee ? 10 : 4, 5); sfx.flesh(volAt(t.pos) * 0.8); }
  if (attacker === player && amount > 0) showHitmark(opts.headshot);
  if (t === player && amount > 0) { hurtFlash(); sfx.hurt(); }
  if (practice.on && attacker === player) {
    damageNumber(point, amount, opts.headshot, opts.blocked);
    practice.last = { dmg: amount, head: !!opts.headshot, blocked: !!opts.blocked };
    practice.hits.push({ t: match.time, dmg: amount });
  }
  if (t.hp <= 0) kill(t, attacker, opts);
  return 'hit';
}

function kill(t, attacker, opts) {
  const how = opts.melee ? '⚔' : opts.wave ? '〜' : opts.headshot ? '◎' : '▸';
  t.alive = false; t.hp = 0; t.deaths++;
  t.respawnT = 3;
  attacker.kills++;
  burst(new THREE.Vector3(t.pos.x, t.pos.y + 1.1, t.pos.z), t.color, 30, 9);
  sfx.death();
  addFeed(`<b style="color:${attacker.color}">${esc(attacker.name)}</b> ${how} <span style="color:${attacker.weapon.color}">${attacker.weapon.name}</span> <b style="color:${t.color}">${esc(t.name)}</b>`);
  if (attacker === player) { sfx.kill(); flashMsg(`${t.name} を倒した`, 1.2); }
  if (t === player) {
    ui.death.innerHTML = `<b>やられた！</b><br><span style="color:${attacker.color}">${attacker.name}</span> の ${attacker.weapon.name}<br><small id="respawnT"></small>`;
    ui.death.style.display = 'block';
  }
  if (practice.on) { t.respawnT = 1.5; return; }
  if (match.mode === 'point') return; // 拠点確保は拠点で決着する
  if (match.teams ? teamScore(attacker.team) >= match.killTarget : attacker.kills >= match.killTarget) endMatch(attacker);
}

function respawn(f) {
  if (practice.on && (f.isDummy || f === player)) {
    f.reset(); f.alive = true;
    if (f.isDummy) { f.pos.copy(f.home); f.invulnT = 0; return; }
    f.pos.set(RS.x, 0, RS.z); f.yaw = 0; f.pitch = 0; // 距離の線はここから測っている
    pl.yaw = 0; pl.pitch = 0; ui.death.style.display = 'none'; updateSlots();
    return;
  }
  const p = world.pickSpawn(fighters.filter(o => o !== f && o.alive && !isAlly(o, f)).map(o => o.pos), match.teams ? f.team : -1);
  f.pos.copy(p);
  f.yaw = Math.atan2(p.x, p.z); // 中央を向く
  f.pitch = 0;
  f.reset();
  f.alive = true;
  if (f === player) { ui.death.style.display = 'none'; pl.yaw = f.yaw; pl.pitch = 0; updateSlots(); }
}

function removeProjectile(p, i) {
  scene.remove(p.mesh);
  if (!p.wave) p.mesh.material.dispose();
  projectiles.splice(i, 1);
}
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    const a = p.pos, b = _v2.copy(p.pos).addScaledVector(p.vel, dt);
    let tHit = world.segHit(a.x, a.y, a.z, b.x, b.y, b.z);
    let target = null;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    for (const f of fighters) {
      if (f === p.owner || !f.alive || isAlly(f, p.owner)) continue; // 味方の弾はすり抜ける
      // 線分と円柱の当たり（水平面で最近点を求める）
      let t = l2 > 1e-9 ? ((f.pos.x - a.x) * dx + (f.pos.z - a.z) * dz) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const cx = a.x + dx * t - f.pos.x, cz = a.z + dz * t - f.pos.z;
      const r = p.radius;
      if (cx * cx + cz * cz > r * r) continue;
      const y = a.y + dy * t;
      if (y < f.pos.y || y > f.pos.y + F.HEIGHT) continue;
      if (tHit == null || t < tHit) { tHit = t; target = f; }
    }
    if (tHit != null) {
      const hp = new THREE.Vector3(a.x + dx * tHit, a.y + dy * tHit, a.z + dz * tHit);
      if (target && (p.visualOnly || online.on)) burst(hp, 0xff4466, 3, 3); // 対人戦の弾は見た目だけ（当たりはサーバー）
      else if (target) {
        const head = hp.y > target.pos.y + 1.5;
        if (p.wave) damage(target, p.dmg, p.owner, { wave: true, point: hp });
        else damage(target, p.dmg * (head ? (p.w.headMul || 1.5) : 1), p.owner, { headshot: head, point: hp });
      } else burst(hp, p.w.color, 3, 3);
      removeProjectile(p, i);
      continue;
    }
    p.pos.copy(b);
    p.life -= dt;
    p.vis.multiplyScalar(Math.max(0, 1 - dt * 12)); // 見た目のずれを徐々になくす
    p.mesh.position.copy(p.pos).add(p.vis).addScaledVector(p.vel, -p.len / 2 / p.speed);
    p.mesh.lookAt(_v.copy(p.mesh.position).add(p.vel));
    if (p.wave) p.mesh.children.forEach(m => m.material.opacity = Math.min(0.8, p.life * 2));
    if (p.life <= 0) removeProjectile(p, i);
  }
}

// ---------- HUD 更新 ----------
let msgTimer = 0;
function flashMsg(text, t = 1.6) { ui.msg.textContent = text; ui.msg.style.opacity = 1; msgTimer = t; }
let hitTimer = 0;
function showHitmark(head) { ui.hitmark.style.opacity = 1; ui.hitmark.classList.toggle('head', !!head); hitTimer = 0.15; sfx.hitmark(); }
function hurtFlash() { ui.dmg.style.opacity = 1; setTimeout(() => ui.dmg.style.opacity = 0, 160); shake = 0.15; }
function addFeed(html) {
  const el = document.createElement('div');
  el.innerHTML = html;
  ui.feed.prepend(el);
  setTimeout(() => el.remove(), 5000);
  while (ui.feed.children.length > 5) ui.feed.lastChild.remove();
}
function updateSlots() {
  ui.slots.innerHTML = player.weapons.map((w, i) =>
    `<div class="slot ${i === player.slot ? 'on' : ''}"><kbd>${i + 1}</kbd> <span style="color:${w.color}">■</span> ${w.name}</div>`).join('');
}
function updateHud() {
  const f = player, w = f.weapon;
  ui.hp.textContent = Math.ceil(f.hp);
  ui.hpfill.style.width = f.hp + '%';
  ui.hpfill.style.background = f.hp < 35 ? 'var(--danger)' : '';
  ui.weapon.textContent = w.name;
  if (w.kind === 'gun') {
    ui.ammo.textContent = f.ammo[f.slot]; ui.ammoMax.textContent = '/ ' + w.mag;
    ui.ammoHint.textContent = f.guard ? 'シールド展開中（撃てない）' : f.reloadT > 0 ? 'リロード中…' : '右クリック：構える ・ R：リロード' + (f.shield ? ' ・ V：シールド' : '');
  } else {
    ui.ammo.textContent = '⚔'; ui.ammoMax.textContent = '';
    ui.ammoHint.textContent = f.guard ? (f.parrying ? 'パリィ受付中！' : 'ガード中') : '右クリック：ガード（出した瞬間はパリィ）';
  }
  // 照準の開き＝今のブレ幅を画面上の距離に換算
  const adsDone = f.aiming && (viewModels[f.slot] ? (viewModels[f.slot].userData.ads || 0) > 0.85 : true);
  ui.cross.className = w.kind === 'melee' ? 'melee' : adsDone ? 'ads' : '';
  renderSkills(f, w);
  if (w.kind === 'gun') {
    const px = Math.tan(f.spreadNow()) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (innerHeight / 2);
    ui.cross.style.setProperty('--gap', Math.max(5, Math.min(140, px + f.recoil * 6)).toFixed(1) + 'px');
  }
  const sight = w.parts && w.parts.sight;
  ui.reticle.className = w.kind === 'gun' && adsDone && sight !== 'scope' ? sight : '';
  const room = online.on ? `ルーム ${esc(online.room)}（${fighters.length}人） ・ ` : '';
  if (practice.on) {
    practice.hits = practice.hits.filter(h => match.time - h.t < 5);
    const sum = practice.hits.reduce((s, h) => s + h.dmg, 0);
    const l = practice.last;
    ui.score.innerHTML = `練習場 ・ 最後のダメージ <b>${l ? l.dmg : '-'}</b>${l && l.head ? '（頭）' : l && l.blocked ? '（ガード）' : ''}` +
      ` ・ 直近5秒の合計 <b>${sum}</b> ・ 倒した数 <b>${player.kills}</b>`;
  } else if (match.mode === 'point') {
    const pg = match.pg;
    ui.score.innerHTML = room + (pg && pg.scores ? `<span style="color:${TEAMS[0].color}">青 <b>${pg.scores[0]}</b></span> − <span style="color:${TEAMS[1].color}"><b>${pg.scores[1]}</b> 赤</span> ・ ` : '') +
      `あなたは<span style="color:${TEAMS[player.team].color}">${TEAMS[player.team].name}チーム</span> ・ 拠点を${pg ? pg.target : '-'}回確保で勝ち`;
  } else if (match.teams) {
    ui.score.innerHTML = room + `<span style="color:${TEAMS[0].color}">青 <b>${teamScore(0)}</b></span> − <span style="color:${TEAMS[1].color}"><b>${teamScore(1)}</b> 赤</span> ・ あなたは<span style="color:${TEAMS[player.team].color}">${TEAMS[player.team].name}チーム</span> ・ 目標 ${match.killTarget}キル`;
  } else {
    const rival = Math.max(0, ...fighters.filter(o => o !== player).map(o => o.kills));
    ui.score.innerHTML = room + `あなた <b>${player.kills}</b> ・ ライバル最高 <b>${rival}</b> ・ 目標 ${match.killTarget}キル`;
  }
  if (ui.board.style.display === 'block') ui.board.innerHTML = renderBoard();
  if (!player.alive) { const el = $('respawnT'); if (el) el.textContent = `${Math.ceil(player.respawnT)} 秒後に復活`; }
}
let skillsKey = '';
const skillReadyPrev = {};
function renderSkills(f, w) {
  if (w.kind !== 'melee') { ui.skills.style.display = 'none'; skillsKey = ''; return; }
  ui.skills.style.display = 'flex';
  const key = w.type + w.parts.weight;
  if (key !== skillsKey) {
    skillsKey = key;
    ui.skills.innerHTML = DA.SKILL_ORDER.map(k => `<div class="sk" data-k="${k}"><kbd>${w.skills[k].key}</kbd><span>${w.skills[k].name}</span><i></i><b></b></div>`).join('');
  }
  for (const el of ui.skills.children) {
    const k = el.dataset.k, cd = Math.max(0, f.skillCd[k]), max = w.skills[k].cd;
    el.querySelector('i').style.height = (cd / max * 100).toFixed(1) + '%';
    el.querySelector('b').textContent = cd > 0 ? cd.toFixed(1) : '';
    el.classList.toggle('ready', cd <= 0);
    if (cd <= 0 && skillReadyPrev[k] === false) sfx.skillReady();
    skillReadyPrev[k] = cd <= 0;
  }
}
function renderBoard(title) {
  const table = list => {
    const sorted = [...list].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const rows = sorted.map((f, i) => `<tr class="${f === player ? 'me' : ''}"><td>${i + 1}</td><td style="color:${f.color}">${esc(f.name)}</td>` +
      `<td>${f.weapons.map(w => w.name).join(' / ')}</td><td>${f.kills}</td><td>${f.deaths}</td></tr>`).join('');
    return `<div class="tscroll"><table><tr><th>#</th><th>名前</th><th>武器</th><th>キル</th><th>デス</th></tr>${rows}</table></div>`;
  };
  if (!match.teams) return `${title || ''}${table(fighters)}`;
  return (title || '') + [0, 1].map(t => `<h3 class="tname" style="color:${TEAMS[t].color}">${TEAMS[t].name}チーム　${teamScore(t)}キル</h3>${table(fighters.filter(f => f.team === t))}`).join('');
}

// ---------- プレイヤー入力 ----------
const keys = {};
const pl = { yaw: 0, pitch: 0, fire: false, firePressed: false, alt: false, switchTo: -1, reload: false, skill: null, sens: 0.0022 };
function look(dx, dy) {
  const w = player && player.weapon;
  const s = pl.sens * (w ? w.sens : 1) / (player && player.aiming ? w.zoom * 0.8 : 1); // 武器ごとの感度
  pl.yaw -= dx * s;
  pl.pitch = Math.max(-1.5, Math.min(1.5, pl.pitch - dy * s));
  swayX = Math.max(-0.04, Math.min(0.04, swayX - dx * 0.0002));
  swayY = Math.max(-0.04, Math.min(0.04, swayY - dy * 0.0002));
}
let dragLook = false;
document.addEventListener('mousemove', e => {
  if (!match.running || match.paused) return;
  if (document.pointerLockElement === canvas) { if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) look(e.movementX, e.movementY); } // 異常な跳びは無視
  else if (dragLook && Math.abs(e.movementX) < 120 && Math.abs(e.movementY) < 120) look(e.movementX, e.movementY); // 固定できない環境ではドラッグで視点操作
});
document.addEventListener('keydown', e => {
  if (!match.running) return;
  keys[e.code] = true;
  if (e.code === 'Digit1') pl.switchTo = 0;
  if (e.code === 'Digit2') pl.switchTo = 1;
  if (e.code === 'KeyQ') pl.switchTo = player.slot ? 0 : 1;
  if (e.code === 'KeyR') { pl.reload = true; pl.skill = 'wave'; } // 剣のときは飛ぶ斬撃
  if (e.code === 'KeyE') pl.skill = 'dash';
  if (e.code === 'KeyF') pl.skill = 'spin';
  if (e.code === 'KeyC') pl.skill = 'leap';
  if (e.code === 'KeyV') pl.shieldKey = true;
  if (e.code === 'Tab') { e.preventDefault(); ui.board.innerHTML = renderBoard(); ui.board.style.display = 'block'; }
  if (e.code === 'Space') e.preventDefault();
});
document.addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'Tab') ui.board.style.display = 'none';
  if (e.code === 'KeyV') pl.shieldKey = false;
});
document.addEventListener('wheel', e => { if (match.running && !match.paused) pl.switchTo = player.slot ? 0 : 1; }, { passive: true });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mousedown', e => {
  if (!match.running || match.paused) return;
  if (e.button === 0) { pl.fire = true; pl.firePressed = true; }
  if (e.button === 2) pl.alt = true;
  if (document.pointerLockElement !== canvas) dragLook = true;
});
document.addEventListener('mouseup', e => {
  if (e.button === 0) pl.fire = false;
  if (e.button === 2) pl.alt = false;
  dragLook = false;
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && match.running && !match.over) setPaused(true);
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
function lockPointer() {
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
}

function playerInput() {
  const inp = DA.emptyInput();
  inp.mz = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  inp.mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  inp.jump = !!keys.Space;
  inp.sprint = !!(keys.ShiftLeft || keys.ShiftRight);
  inp.fire = pl.fire; inp.firePressed = pl.firePressed; inp.alt = pl.alt;
  inp.reload = pl.reload; inp.switchTo = pl.switchTo;
  inp.yaw = pl.yaw; inp.pitch = pl.pitch;
  inp.skill = pl.skill;
  inp.shield = !!pl.shieldKey;
  pl.firePressed = false; pl.reload = false; pl.switchTo = -1; pl.skill = null;
  return inp;
}

// ---------- 拠点確保 ----------
// 拠点：地面の円＋確保ゲージの輪＋光の柱。画面には方向と距離の印、上部に状態とゲージ
function activePoint() {
  const pg = match.pg;
  if (match.mode !== 'point' || !pg || pg.state === 'done' || pg.cur == null) return null;
  return world.points[pg.cur] || null;
}
const PT_NEUTRAL = new THREE.Color(0xe7e4dc), PT_CONTEST = new THREE.Color(0xff9a3c);
const ptView = (() => {
  const g = new THREE.Group();
  const mat = (o) => new THREE.MeshBasicMaterial(Object.assign({ transparent: true, depthWrite: false, side: THREE.DoubleSide }, o));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), mat({ opacity: 0.12 }));
  const edge = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 64), mat({ opacity: 0.8 }));
  const fill = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.9, 64, 1, Math.PI / 2, Math.PI * 2), mat({ opacity: 0.85 }));
  for (const m of [disc, edge, fill]) m.rotation.x = -Math.PI / 2;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 60, 16, 1, true), mat({ opacity: 0.22 }));
  beam.position.y = 30;
  g.add(disc, edge, fill, beam);
  g.visible = false;
  scene.add(g);
  return { g, disc, edge, fill, beam };
})();
function teamColor(t) { return t === 0 || t === 1 ? new THREE.Color(TEAMS[t].color) : PT_NEUTRAL; }
function updatePointView(dt) {
  const pg = match.pg, pt = activePoint();
  const on = !!pt && (match.running || match.over) && ui.hud.style.display !== 'none';
  ptView.g.visible = on;
  ui.ptbar.style.display = on ? 'block' : 'none';
  ui.ptmark.style.display = on ? 'block' : 'none';
  if (!on) return;
  ptView.g.position.set(pt.x, pt.y + 0.04, pt.z);
  ptView.g.scale.set(pt.r, 1, pt.r);
  ptView.beam.scale.set(1 / pt.r, 1, 1 / pt.r);
  const next = pg.state === 'next';
  const flash = pg.contested && Math.sin(match.time * 12) > 0;
  const col = flash ? PT_CONTEST : teamColor(pg.team);
  ptView.edge.material.color.copy(col); ptView.disc.material.color.copy(col); ptView.beam.material.color.copy(col);
  ptView.fill.material.color.copy(teamColor(pg.team));
  ptView.edge.material.opacity = next ? 0.3 + 0.3 * Math.abs(Math.sin(match.time * 3)) : 0.85;
  ptView.beam.material.opacity = next ? 0.1 : 0.22;
  ptView.fill.geometry.setDrawRange(0, 6 * Math.round(64 * Math.max(0, Math.min(1, pg.prog || 0))));
  // 上部の状態とゲージ
  const pct = Math.round((pg.prog || 0) * 100);
  let label;
  if (next) label = `次の拠点「${pt.name}」 ・ あと ${Math.ceil(pg.wait)} 秒で有効`;
  else if (pg.contested) label = `「${pt.name}」 争奪中！`;
  else if (pg.team === 0 || pg.team === 1) label = `${TEAMS[pg.team].name}チームが「${pt.name}」を確保中 ${pct}%`;
  else label = `拠点「${pt.name}」 ・ 円の中に入って確保しよう`;
  ui.ptbar.querySelector('.ptl').textContent = label;
  const bar = ui.ptbar.querySelector('i');
  bar.style.width = (next ? 0 : pct) + '%';
  bar.style.background = pg.team === 0 || pg.team === 1 ? TEAMS[pg.team].color : '#e7e4dc';
  // 画面上の方向と距離の印（画面の外にあるときは端に出す）
  const v = new THREE.Vector3(pt.x, pt.y + 2.6, pt.z).project(camera);
  const W = innerWidth, H = innerHeight;
  let sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
  const behind = v.z > 1;
  const off = behind || sx < 60 || sx > W - 60 || sy < 90 || sy > H - 150;
  let arrow = '';
  if (off) {
    // 画面の外：中心を囲む楕円の上に、向きを示す矢印付きで出す（後ろにあるときは向きを反転）
    let dx = (v.x) * (behind ? -1 : 1), dy = (-v.y) * (behind ? -1 : 1);
    if (behind) dy = Math.max(Math.abs(dy), 0.6); // 後ろにあるときは下側に出す（左右の向きはそのまま）
    const a = Math.atan2(dy, dx);
    sx = W / 2 + Math.cos(a) * W * 0.36; sy = H / 2 + Math.sin(a) * H * 0.32;
    arrow = `<span class="arr" style="transform:rotate(${(a * 180 / Math.PI).toFixed(0)}deg)">➤</span> `;
  }
  const dist = player ? Math.round(Math.hypot(pt.x - player.pos.x, pt.z - player.pos.z)) : 0;
  const inside = player && player.alive && DA.inZone(pt, { x: player.pos.x, y: player.pos.y, z: player.pos.z });
  ui.ptmark.style.transform = `translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px) translate(-50%, -50%)`;
  ui.ptmark.innerHTML = inside ? '◆ 確保エリアの中' : `${arrow}◆ ${dist}m`;
  ui.ptmark.style.color = '#' + col.getHexString();
  ui.ptmark.classList.toggle('off', off);
}
// サーバーから届いた拠点の状態を表示用にそのまま使う
function applyPoint(s) {
  if (!s || match.mode !== 'point') return;
  const i = s.i | 0;
  if (!world.points[i]) return;
  match.pg = { cur: i, team: s.team === 0 || s.team === 1 ? s.team : -1, prog: +s.prog || 0, state: s.state, wait: +s.wait || 0,
    scores: Array.isArray(s.scores) ? s.scores.map(v => v | 0) : [0, 0], contested: !!s.contested, target: s.target | 0 };
}
function onPointEvents(evs) {
  for (const e of evs || []) {
    if (e.type === 'capture') {
      const ours = player && e.team === player.team;
      flashMsg(`${TEAMS[e.team].name}チームが拠点を確保！`, 2);
      addFeed(`<b style="color:${TEAMS[e.team].color}">${TEAMS[e.team].name}チーム</b> が「${esc(e.name || '拠点')}」を確保`);
      if (ours) { tone(660, 0.12, 'triangle', 0.12); tone(990, 0.2, 'triangle', 0.12, 1, 0.12); }
      else { tone(300, 0.25, 'square', 0.1, 0.6); }
    }
    if (e.type === 'active') { flashMsg('拠点が有効になった', 1.2); tone(520, 0.1, 'triangle', 0.08); }
    if (e.type === 'win' && !online.on) endMatch(fighters.find(f => f.team === e.team) || player);
  }
}

// ---------- オンライン対戦 ----------
// 自分の動きを 20 回/秒 送り、ほかの人の動きを受け取って表示する。
// 当たり判定・ダメージ・HP・やられた判定はサーバーが行う。ブラウザは「撃った・振った」を伝え、結果を表示するだけ。
const online = { on: false, ws: null, sendT: 0, room: '', closing: false };
const r3 = v => Math.round(v * 1000) / 1000;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
function netSend(t, data) {
  if (!online.on || !online.ws || online.ws.readyState !== 1) return;
  online.ws.send(JSON.stringify(Object.assign({ t }, data)));
}
const byId = id => fighters.find(f => f.id === id);

function sendState() {
  const f = player;
  netSend('state', {
    p: [r3(f.pos.x), r3(f.pos.y), r3(f.pos.z)], v: [r3(f.vel.x), r3(f.vel.y), r3(f.vel.z)],
    y: r3(f.yaw), pi: r3(f.pitch), s: f.slot, hp: Math.ceil(f.hp), a: f.alive ? 1 : 0,
    g: f.guard ? 1 : 0, ai: f.aiming ? 1 : 0, sw: r3(f.swingT), sd: r3(f.swingDur), sk: f.swingKind, sc: f.swingCount,
    d: r3(Math.max(0, f.dashT)), r: r3(f.recoil),
  });
}

// ネット越しの設定は信用せず、知らない武器は既定のものに置き換える
function safeLoadout(lo) {
  const def = DA.defaultLoadout();
  return [0, 1].map(i => {
    const c = lo && lo[i];
    if (!c || !DA.WEAPONS[c.type]) return def[i];
    const cfg = DA.makeConfig(c.type, /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : DA.COLORS[0]);
    for (const k in cfg.parts) if (c.parts && typeof c.parts[k] === 'string') cfg.parts[k] = c.parts[k];
    return cfg;
  });
}
function addRemote(info) {
  if (byId(info.id)) return;
  const f = new DA.Fighter({ id: info.id, name: String(info.name).slice(0, 10), color: info.color, loadout: safeLoadout(info.loadout), shield: info.shield });
  f.isRemote = true;
  f.team = info.team;
  f.kills = info.kills || 0; f.deaths = info.deaths || 0;
  f.alive = false; f.invulnT = 0;
  fighters.push(f);
  makeFighterView(f);
}
function removeRemote(id) {
  const f = byId(id);
  if (!f) return;
  removeFighterView(f);
  fighters = fighters.filter(o => o !== f);
}
function applyScores(list) {
  for (const sc of list || []) { const f = byId(sc.id); if (f) { f.kills = sc.kills; f.deaths = sc.deaths; } }
}
function applyState(f, m) {
  if (!Array.isArray(m.p) || !Array.isArray(m.v)) return;
  if (!f.net) f.net = { target: new THREE.Vector3(), yaw: 0, at: 0 };
  f.net.target.set(+m.p[0] || 0, +m.p[1] || 0, +m.p[2] || 0);
  f.vel.set(+m.v[0] || 0, +m.v[1] || 0, +m.v[2] || 0);
  f.net.yaw = +m.y || 0; f.pitch = +m.pi || 0;
  f.net.at = performance.now();
  if (m.s === 0 || m.s === 1) f.slot = m.s;
  f.hp = +m.hp || 0;
  if (m.a && !f.alive) { f.alive = true; f.pos.copy(f.net.target); f.yaw = f.net.yaw; } // 復活したら瞬間移動
  if (!m.a) f.alive = false;
  f.guard = !!m.g; f.aiming = !!m.ai; f.dashT = +m.d || 0; f.recoil = +m.r || 0;
  f.swingKind = m.sk === 'spin' || m.sk === 'wave' ? m.sk : 'normal';
  f.swingDur = +m.sd || 0.5; f.swingCount = m.sc | 0;
  if (Math.abs(f.swingT - (+m.sw)) > 0.15) f.swingT = +m.sw;
}
// ほかの人の位置を、受け取った位置へ滑らかに寄せる（少し先を予測する）
function updateRemotes(dt) {
  for (const f of fighters) {
    if (!f.isRemote || !f.net) continue;
    const ahead = Math.min(0.1, (performance.now() - f.net.at) / 1000);
    const tgt = _v.copy(f.net.target).addScaledVector(f.vel, ahead);
    if (f.pos.distanceTo(tgt) > 4) f.pos.copy(tgt); else f.pos.lerp(tgt, Math.min(1, dt * 15));
    f.yaw += angDiff(f.net.yaw, f.yaw) * Math.min(1, dt * 20);
    f.walkT += dt * Math.hypot(f.vel.x, f.vel.z) * 1.6;
    if (f.swingT >= 0) { f.swingT += dt; if (f.swingT >= f.swingDur) f.swingT = -1; }
    if (f.dashT > 0) f.dashT -= dt;
    if (f.view) f.view.flash -= dt;
  }
}

function onNetMessage(m) {
  const f = m.id != null ? byId(m.id) : null;
  switch (m.t) {
    case 'welcome':
      player.id = m.id; player.color = m.color; player.team = m.team;
      online.room = m.room;
      match.killTarget = m.killTarget;
      match.teams = !!m.teams;
      match.mode = m.mode === 'point' ? 'point' : 'dm';
      match.killTarget = match.mode === 'point' ? Infinity : m.killTarget;
      match.pg = null;
      useMap(['town', 'office', 'front'].includes(m.map) ? m.map : 'pvp'); // マップはルームを作った人の設定
      if (m.pg) applyPoint(m.pg);
      if (match.teams) { removeFighterView(player); makeFighterView(player); } // 自分の色をチーム色に
      respawn(player); // チーム戦なら自陣側から出る
      (m.players || []).forEach(addRemote);
      match.running = true; match.over = false;
      flashMsg(`ルーム「${m.room}」に参加`, 1.6);
      break;
    case 'join': addRemote(m.player); addFeed(`<b style="color:${m.player.color}">${esc(m.player.name)}</b> が参加`); break;
    case 'leave': { const o = byId(m.id); if (o) addFeed(`<b style="color:${o.color}">${esc(o.name)}</b> が退出`); removeRemote(m.id); break; }
    case 'state': if (f) applyState(f, m); break;
    case 'fire': {
      if (!f || !Array.isArray(m.d)) break;
      const w = f.weapon;
      if (w.kind !== 'gun') break;
      const o = new THREE.Vector3(+m.o[0], +m.o[1], +m.o[2]);
      let from = null;
      if (f.view) { f.view.mesh.updateMatrixWorld(true); from = f.view.weapons[f.slot].userData.muzzle.getWorldPosition(new THREE.Vector3()); }
      for (const d of m.d.slice(0, 12)) {
        spawnProjectile(f, o, new THREE.Vector3(+d[0], +d[1], +d[2]).normalize(), w, from);
        projectiles[projectiles.length - 1].visualOnly = true;
      }
      if (f.view) f.view.flash = 0.05;
      sfx.gun(w, volAt(f.pos) * 0.8);
      break;
    }
    case 'swing':
      if (!f || f.weapon.kind !== 'melee') break;
      f.swingKind = m.k === 'spin' || m.k === 'wave' ? m.k : 'normal'; f.swingCount = m.c | 0; f.swingDur = +m.dur || f.weapon.swing; f.swingT = 0;
      sfx.swing(f.weapon, volAt(f.pos)); slashFx(f);
      break;
    case 'skill':
      if (!f || f.weapon.kind !== 'melee') break;
      if (m.sk === 'dash') { f.dashT = f.weapon.skills.dash.time; f.dashDir.set(-Math.sin(f.yaw), 0, -Math.cos(f.yaw)); }
      if (m.sk === 'dash' || m.sk === 'leap') hooks.onSkill.call(null, f, m.sk);
      break;
    case 'wave':
      if (!f || f.weapon.kind !== 'melee') break;
      spawnWave(f); projectiles[projectiles.length - 1].visualOnly = true;
      sfx.wave(volAt(f.pos));
      break;
    case 'fx':
      if (!f) break;
      if (m.k === 'block') { if (f.shield) { sfx.shieldHit(volAt(f.pos)); if (f.view) f.view.shieldFlash = 1; } else sfx.clash(volAt(f.pos)); }
      if (m.k === 'parry') { sfx.parry(); burst(new THREE.Vector3(f.pos.x, f.pos.y + 1.3, f.pos.z), 0xffffff, 14, 6); }
      break;
    case 'hp': { // 自分の HP（サーバーが決める）。被弾ならその演出も
      player.hp = Math.max(0, +m.hp || 0);
      if (m.parried) { sfx.parry(); flashMsg('パリィ！', 0.7); shake = 0.1; burst(new THREE.Vector3(player.pos.x, player.pos.y + 1.3, player.pos.z), 0xffffff, 10, 5); break; }
      if (m.blocked) { if (player.shield) { sfx.shieldHit(1); player.view.shieldFlash = 1; } else sfx.clash(1); }
      if (m.dmg > 0) { hurtFlash(); sfx.hurt(); player.regenT = 0; }
      if (Array.isArray(m.kb)) { player.vel.x += +m.kb[0] || 0; player.vel.z += +m.kb[1] || 0; }
      break;
    }
    case 'hitmark': // 自分の攻撃が当たった（サーバーが確認した）
      if (m.dmg > 0) showHitmark(!!m.head);
      if (m.blocked) sfx.clash(0.5);
      break;
    case 'correct': // 動きがおかしいとサーバーが判断した：位置を戻す
      if (Array.isArray(m.p)) { player.pos.set(+m.p[0] || 0, +m.p[1] || 0, +m.p[2] || 0); player.vel.set(0, 0, 0); }
      break;
    case 'ping': netSend('pong', { s: m.s }); break;
    case 'point': applyPoint(m.pg); onPointEvents((m.ev || []).filter(e => e.type !== 'win')); break;
    case 'parried': // 自分の攻撃が弾かれた
      player.staggerT = 0.9; player.swingT = -1; player.dashT = 0;
      sfx.parry(); flashMsg('弾かれた！', 0.7);
      break;
    case 'kill': {
      applyScores(m.scores);
      const v = byId(m.victim), k = m.killer != null ? byId(m.killer) : null;
      if (v && v.isRemote) { v.alive = false; burst(new THREE.Vector3(v.pos.x, v.pos.y + 1.1, v.pos.z), v.color, 30, 9); sfx.death(); }
      if (v === player && player.alive) {
        player.alive = false; player.hp = 0; player.respawnT = 3;
        burst(new THREE.Vector3(player.pos.x, player.pos.y + 1.1, player.pos.z), player.color, 30, 9); sfx.death();
        ui.death.innerHTML = `<b>やられた！</b><br>` + (k ? `<span style="color:${k.color}">${esc(k.name)}</span> の ${esc(m.weapon || '')}` : '') + `<br><small id="respawnT"></small>`;
        ui.death.style.display = 'block';
      }
      if (v) addFeed(k ? `<b style="color:${k.color}">${esc(k.name)}</b> ${esc(m.how || '▸')} ${esc(m.weapon || '')} <b style="color:${v.color}">${esc(v.name)}</b>`
                       : `<b style="color:${v.color}">${esc(v.name)}</b> がやられた`);
      if (k === player && v !== player) { sfx.kill(); flashMsg(`${v ? v.name : ''} を倒した`, 1.2); }
      break;
    }
    case 'end': {
      applyScores(m.scores);
      const w = byId(m.winner) || player;
      match.over = true; match.running = false;
      if (document.pointerLockElement) document.exitPointerLock();
      const won = match.teams ? m.team === player.team : w === player;
      if (m.pg) applyPoint(m.pg);
      const head = match.teams ? `${TEAMS[m.team] ? TEAMS[m.team].name : ''}チームの勝ち` + (match.mode === 'point' && match.pg ? `（拠点 青 ${match.pg.scores[0]} − ${match.pg.scores[1]} 赤）` : '') : `${esc(w.name)} の勝ち`;
      ui.result.querySelector('.inner').innerHTML = renderBoard(`<h2>${won ? '勝利！' : '敗北'}</h2><p>${head} ・ ${Math.round(m.restartIn / 1000)}秒後に次の試合が始まります</p>`);
      ui.result.style.display = 'flex';
      break;
    }
    case 'restart':
      applyScores(m.scores);
      ui.result.style.display = 'none';
      match.over = false; match.running = true;
      respawn(player);
      flashMsg('次の試合 ENGAGE', 1.5);
      setPaused(true); // クリックで再開（マウスの固定にはクリックが必要）
      break;
    case 'error':
      online.error = m.msg;
      break;
  }
}

function connectOnline(opts) {
  let url = String(opts.online.server || '').trim();
  if (!url) url = location.host || 'localhost:3000';
  url = url.replace(/^http/, 'ws');
  if (!/^wss?:\/\//.test(url)) url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + url;
  online.on = true; online.closing = false; online.error = null;
  flashMsg('サーバーに接続中…', 10);
  let ws;
  try { ws = new WebSocket(url); } catch (e) { netFailed('接続先のアドレスが正しくありません'); return; }
  online.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', room: opts.online.room, name: opts.name, loadout: opts.loadout, shield: opts.shield, killTarget: opts.killTarget, teams: !!opts.teams, map: opts.map, mode: opts.mode, pointTarget: opts.pointTarget }));
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } onNetMessage(m); };
  ws.onclose = () => { if (!online.closing) netFailed(online.error || 'サーバーとの接続が切れました（サーバーが起動しているか、アドレスが正しいか確認してください）'); };
}
function netFailed(msg) {
  online.on = false;
  match.running = false; match.over = true;
  if (document.pointerLockElement) document.exitPointerLock();
  ui.pause.style.display = 'none';
  ui.result.querySelector('.inner').innerHTML = `<h2>接続できません</h2><p>${esc(msg)}</p>`;
  ui.result.style.display = 'flex';
}
function closeOnline() {
  if (online.ws) { online.closing = true; try { online.ws.close(); } catch (_) {} }
  online.ws = null; online.on = false;
}

// ---------- 試合の進行 ----------
function startMatch(opts) {
  ensureAudio();
  settings = opts;
  fighters.forEach(removeFighterView);
  projectiles.splice(0).forEach(p => scene.remove(p.mesh));
  effects.splice(0).forEach(fx => scene.remove(fx.obj));
  ui.feed.innerHTML = '';

  closeOnline();
  practice.on = !!opts.practice; practice.hits = []; practice.last = null;
  useMap(practice.on ? 'range' : ['town', 'office', 'front'].includes(opts.map) ? opts.map : opts.online ? 'pvp' : 'standard'); // アリーナはオンラインだと遮蔽物の多い版
  match.mode = !opts.practice && opts.mode === 'point' ? 'point' : 'dm';
  match.teams = !opts.practice && (!!opts.teams || match.mode === 'point');
  player = new DA.Fighter({ id: 0, name: opts.name || 'あなた', color: match.teams ? TEAMS[0].color : '#5a8fc8', loadout: opts.loadout, shield: opts.shield });
  player.team = 0;
  fighters = [player];
  const rnd = Math.random;
  if (practice.on) fighters.push(...makeDummies());
  for (let i = 0; i < (opts.online || practice.on ? 0 : opts.bots); i++) {
    // ボットは「銃＋近接」か「近接2本」か「銃2丁」のどれか
    const r = rnd();
    const lo = r < 0.6 ? [DA.randomConfig('gun'), DA.randomConfig('melee')] : r < 0.8 ? [DA.randomConfig('melee'), DA.randomConfig('melee')] : [DA.randomConfig('gun'), DA.randomConfig('gun')];
    if (rnd() < 0.35) lo.reverse();
    const sr = rnd();
    const b = new DA.Fighter({ id: i + 1, name: BOT_NAMES[i % BOT_NAMES.length], color: BOT_COLORS[i % BOT_COLORS.length], loadout: lo, isBot: true,
      shield: sr < 0.3 ? 'buckler' : sr < 0.45 ? 'tower' : 'none' });
    b.brain = DA.AI.createBrain(opts.difficulty);
    if (match.teams) { b.team = i % 2 === 0 ? 1 : 0; b.color = TEAMS[b.team].color; } // 交互に振り分けて人数をそろえる
    fighters.push(b);
  }
  fighters.forEach(makeFighterView);
  buildViewModels();
  fighters.forEach(respawn);
  match.killTarget = practice.on || match.mode === 'point' ? Infinity : opts.killTarget;
  match.pg = match.mode === 'point' && !opts.online ? DA.createPointGame(world.points, opts.pointTarget || 5) : null;
  match.running = true; match.over = false; match.time = 0;
  if (opts.online) { match.running = false; connectOnline(opts); } // 参加できてから動き出す
  ui.hud.style.display = 'block';
  ui.result.style.display = 'none';
  ui.death.style.display = 'none';
  setPaused(false);
  updateSlots();
  if (practice.on) flashMsg('練習場：的を撃ってみよう', 2);
  else if (match.mode === 'point') flashMsg('拠点を確保せよ', 2);
  else if (!opts.online) flashMsg('ENGAGE', 1.2);
}
function setPaused(p) {
  match.paused = p;
  ui.pause.style.display = p ? 'flex' : 'none';
  if (p) renderPauseSens();
  if (p) { Object.keys(keys).forEach(k => keys[k] = false); pl.fire = pl.alt = pl.shieldKey = false; }
  else { lockPointer(); clock.getDelta(); }
}
function endMatch(winner) {
  match.over = true; match.running = false;
  if (document.pointerLockElement) document.exitPointerLock();
  const won = match.teams ? winner.team === player.team : winner === player;
  const head = match.teams ? `${TEAMS[winner.team].name}チームの勝ち` + (match.mode === 'point' && match.pg ? `（拠点 青 ${match.pg.scores[0]} − ${match.pg.scores[1]} 赤）` : '') : `${esc(winner.name)} の勝ち`;
  ui.result.querySelector('.inner').innerHTML = renderBoard(`<h2>${won ? '勝利！' : '敗北'}</h2><p>${head}</p>`);
  ui.result.style.display = 'flex';
}
function quitMatch() {
  closeOnline();
  match.running = false; match.over = true;
  ui.pause.style.display = 'none'; ui.result.style.display = 'none';
  ui.hud.style.display = 'none';
  if (document.pointerLockElement) document.exitPointerLock();
}

// 一時停止中に武器ごとの感度を調整
function renderPauseSens() {
  const box = document.getElementById('pauseSens');
  box.innerHTML = player.weapons.map((w, i) =>
    `<label class="sensRow"><span>${w.name}</span><input type="range" min="${DA.SENS.min}" max="${DA.SENS.max}" step="${DA.SENS.step}" value="${w.sens}" data-i="${i}"><b>${w.sens.toFixed(2)}</b></label>`).join('');
}
document.getElementById('pauseSens').addEventListener('input', e => {
  const i = +e.target.dataset.i, v = +e.target.value;
  if (!player || isNaN(i)) return;
  player.weapons[i].sens = v;
  e.target.nextElementSibling.textContent = v.toFixed(2);
  if (DA.loadoutScreen) DA.loadoutScreen.setSens(i, v);
});

// ---------- メインループ ----------
const clock = new THREE.Clock();
let shake = 0, camY = 0, fovKick = 0;
function update(dt) {
  match.time += dt;
  // 1) 全員の入力を同じ瞬間の状態から決める（順番による有利・不利をなくす）
  const acts = [];
  for (const f of fighters) {
    if (f.isRemote) continue;
    if (online.on) f.regenT = -1e9; // 対人戦の自然回復はサーバーが行う
    if (!f.alive) { f.respawnT -= dt; if (f.respawnT <= 0) respawn(f); continue; }
    if (f.isDummy) { updateDummy(f, dt); continue; }
    const inp = f === player ? playerInput() : DA.AI.think(f, hooks, dt);
    acts.push([f, Object.assign({}, inp)]); // ボットの入力は使い回されるので写しておく
  }
  // 2) 決めた入力で全員を動かす。動かす順番は毎回入れ替える
  if (acts.length > 1 && (match.frame = (match.frame || 0) + 1) % 2) acts.reverse();
  for (const [f, inp] of acts) {
    if (!f.alive) continue;
    f.step(dt, inp, hooks);
    if (match.over) return;
  }
  // ファイター同士の押し合い
  for (let i = 0; i < fighters.length; i++) for (let j = i + 1; j < fighters.length; j++) {
    const a = fighters[i], b = fighters[j];
    if (!a.alive || !b.alive || Math.abs(a.pos.y - b.pos.y) > 1.5) continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = F.RADIUS * 2;
    if (d < min && d > 1e-4) { const push = (min - d) / 2; a.pos.x -= dx / d * push; a.pos.z -= dz / d * push; b.pos.x += dx / d * push; b.pos.z += dz / d * push; }
  }
  updateProjectiles(dt);
  if (match.mode === 'point' && match.pg && !online.on) {
    const evs = DA.stepPoint(match.pg, fighters.map(f => ({ team: f.team, alive: f.alive, x: f.pos.x, y: f.pos.y, z: f.pos.z })), dt);
    onPointEvents(evs);
  }
  if (online.on) { online.sendT -= dt; if (online.sendT <= 0) { online.sendT = 0.05; sendState(); } }
}
function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const fx = effects[i];
    fx.life -= dt;
    fx.update(fx, dt);
    if (fx.life <= 0) { scene.remove(fx.obj); effects.splice(i, 1); }
  }
}

// 待機画面：アリーナをゆっくり回る
function idleCamera() {
  const t = performance.now() * 0.00005;
  camera.position.set(Math.sin(t) * 46, 20, Math.cos(t) * 46);
  camera.rotation.set(-0.4, t, 0);
  followSun(0, 0);
  camera.fov = BASE_FOV; camera.updateProjectionMatrix();
}

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (match.running && !match.paused) update(dt);
  if (online.on) updateRemotes(dt);
  updatePointView(dt);
  if (player && (match.running || match.over) && ui.hud.style.display !== 'none') {
    fighters.forEach(f => poseFighter(f, dt));
    // カメラ
    const f = player;
    shake = Math.max(0, shake - dt);
    const sh = shake * 0.15;
    // 段差を上ったときに視点がガクッとしないよう、上方向だけ滑らかに
    const eyeTarget = f.eyeY;
    camY = (eyeTarget > camY && eyeTarget - camY < 1) ? camY + (eyeTarget - camY) * Math.min(1, dt * 14) : eyeTarget;
    camera.position.set(f.pos.x + (Math.random() - 0.5) * sh, camY + Math.sin(bobT) * 0.035 * Math.min(1, Math.hypot(f.vel.x, f.vel.z) / 6), f.pos.z + (Math.random() - 0.5) * sh);
    followSun(f.pos.x, f.pos.z);
    camera.rotation.set(f.pitch + f.recoil * 0.025 + (f.staggerT > 0 ? Math.sin(match.time * 30) * 0.02 : 0), f.yaw, 0);
    if (!f.alive) { camera.position.y = f.pos.y + 0.5; camera.rotation.z = 0.4; }
    const zoom = f.aiming ? f.weapon.zoom : 1;
    fovKick = Math.max(0, fovKick - dt * 40);
    const fov = BASE_FOV / zoom + fovKick;
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, Math.min(1, dt * 14)); camera.updateProjectionMatrix(); }
    poseViewModel(dt);
    if (match.running) updateHud();
  } else idleCamera();
  updateEffects(dt);
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) ui.msg.style.opacity = 0; }
  if (hitTimer > 0) { hitTimer -= dt; if (hitTimer <= 0) ui.hitmark.style.opacity = 0; }
  renderer.render(scene, camera);
}
loop();

DA.game = { startMatch, setPaused, quitMatch, lockPointer, get world() { return world; }, hooks, step: update, online, get player() { return player; }, get fighters() { return fighters; }, match, pl };
})(window.DA);
