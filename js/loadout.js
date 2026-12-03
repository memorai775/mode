// 武器カスタマイズ画面
(function (DA) {
'use strict';

const KEY = 'da.loadout.v1';
const $ = id => document.getElementById(id);

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.loadout) && s.loadout.length === 2 && s.loadout.every(c => DA.WEAPONS[c.type])) {
      if (!DA.SHIELDS[s.shield]) s.shield = 'none';
      s.loadout.forEach(c => { c.parts = Object.assign(DA.defaultParts(c.type), c.parts); if (!(c.sens > 0)) c.sens = 1; });
      return s;
    }
  } catch (_) {}
  return { pointTarget: 5, map: 'arena', rule: 'ffa', loadout: DA.defaultLoadout(), shield: 'none', name: 'あなた', bots: 5, killTarget: 15, difficulty: 'normal', mode: 'bots', server: '', room: 'room1' };
}
const state = load();
let slot = 0;
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {} }

// ---------- プレビュー ----------
const pc = $('preview');
const pr = new THREE.WebGLRenderer({ canvas: pc, antialias: true, alpha: true });
pr.setPixelRatio(Math.min(devicePixelRatio, 2));
const ps = new THREE.Scene();
const pcam = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
ps.add(new THREE.HemisphereLight(0xd8dde4, 0x3a362f, 0.9));
const pl = new THREE.DirectionalLight(0xffffff, 1.2); pl.position.set(2, 3, 2); ps.add(pl);
const rim = new THREE.DirectionalLight(0xffc27a, 0.7); rim.position.set(-3, 1, -2); ps.add(rim);
const holder = new THREE.Group();
ps.add(holder);
let previewMesh = null, dragging = false, lastX = 0, spin = 0.6, rotY = -0.6;

function rebuildPreview() {
  while (holder.children.length) holder.remove(holder.children[0]);
  const s = DA.buildStats(state.loadout[slot]);
  previewMesh = DA.buildWeaponMesh(s);
  // 横向きにして中央に置く
  previewMesh.rotation.y = Math.PI / 2;
  if (s.kind === 'melee') previewMesh.rotation.z = 0.25;
  const wrap = new THREE.Group();
  wrap.add(previewMesh);
  const box = new THREE.Box3().setFromObject(wrap);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  previewMesh.position.sub(c);
  const r = Math.max(size.x, size.y, size.z);
  pcam.position.set(0, r * 0.25, r * 1.9);
  pcam.lookAt(0, 0, 0);
  holder.add(wrap);
  previewMesh = wrap;
}
function resizePreview() {
  const w = pc.clientWidth, h = pc.clientHeight;
  if (!w || !h) return;
  if (pc.width !== Math.floor(w * pr.getPixelRatio())) { pr.setSize(w, h, false); pcam.aspect = w / h; pcam.updateProjectionMatrix(); }
}
pc.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; pc.setPointerCapture(e.pointerId); });
pc.addEventListener('pointermove', e => { if (dragging) { rotY += (e.clientX - lastX) * 0.01; lastX = e.clientX; } });
pc.addEventListener('pointerup', () => { dragging = false; });
(function previewLoop() {
  requestAnimationFrame(previewLoop);
  if ($('loadout').style.display === 'none') return;
  resizePreview();
  if (!dragging) rotY += 0.004 * spin;
  holder.rotation.y = rotY;
  pr.render(ps, pcam);
})();

// ---------- UI ----------
function render() {
  const cfg = state.loadout[slot];
  const s = DA.buildStats(cfg);

  $('slotTabs').innerHTML = state.loadout.map((c, i) =>
    `<button class="tab ${i === slot ? 'on' : ''}" data-slot="${i}"><small>${i === 0 ? '主武器 [1]' : '副武器 [2]'}</small>${DA.WEAPONS[c.type].name}</button>`).join('');

  const types = Object.keys(DA.WEAPONS);
  const group = kind => types.filter(t => DA.WEAPONS[t].kind === kind).map(t =>
    `<button class="wcard ${t === cfg.type ? 'on' : ''}" data-type="${t}">${DA.WEAPONS[t].name}</button>`).join('');
  $('types').innerHTML = `<div class="glabel">銃</div><div class="wgrid">${group('gun')}</div><div class="glabel">近接武器</div><div class="wgrid">${group('melee')}</div>`;

  $('desc').textContent = DA.WEAPONS[cfg.type].desc;
  // 盾（左手）
  const sh = DA.SHIELDS[state.shield];
  const pct = v => Math.round(v * 100) + '%';
  $('shieldSel').innerHTML = `<div class="glabel">シールド（左手首）</div><div class="seg">${Object.keys(DA.SHIELDS).map(k =>
    `<button class="${state.shield === k ? 'on' : ''}" data-shield="${k}">${DA.SHIELDS[k].name}</button>`).join('')}</div>
    <div class="sdesc">${sh.desc}</div>` + (state.shield === 'none' ? '' :
    `<div class="nums">正面の弾 ${pct(sh.bullet)}カット ・ 剣のガード +${pct(sh.add)} ・ パリィ受付 ${sh.parry.toFixed(2)}秒 ・ 移動 ${pct(sh.move)}<br>剣：右クリックでシールドごとガード ／ 銃：<kbd>V</kbd> で張る（その間は撃てない）</div>`);
  $('parts').innerHTML = DA.PARTS[s.kind].map(g =>
    `<div class="prow"><span>${g.label}</span><div class="seg">${g.options.map(o =>
      `<button class="${cfg.parts[g.key] === o.id ? 'on' : ''}" data-part="${g.key}" data-opt="${o.id}">${o.name}</button>`).join('')}</div></div>`).join('') +
    `<div class="prow"><span>カラー</span><div class="swatches">${DA.COLORS.map(c =>
      `<button class="sw ${cfg.color === c ? 'on' : ''}" data-color="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>` +
    `<div class="prow"><span>感度</span><div class="sensCtl"><input type="range" id="sens" min="${DA.SENS.min}" max="${DA.SENS.max}" step="${DA.SENS.step}" value="${cfg.sens}"><b id="sensVal">${cfg.sens.toFixed(2)}</b><button class="mini" id="sensReset">1.00</button></div></div>`;

  $('wstats').innerHTML = DA.statBars(s).map(([k, v]) =>
    `<div class="srow"><span>${k}</span><div class="bar"><i style="width:${(v * 100).toFixed(0)}%;background:${cfg.color}"></i></div></div>`).join('') +
    `<div class="nums">${s.kind === 'gun'
      ? `ダメージ ${Math.round(s.dmg)}${s.pellets > 1 ? '×' + s.pellets : ''} ・ 装弾 ${s.mag} ・ リロード ${s.reload.toFixed(1)}秒 ・ ${s.auto ? 'フルオート' : 'セミオート'}`
      : `ダメージ ${Math.round(s.dmg)} ・ 1振り ${s.swing.toFixed(2)}秒 ・ リーチ ${s.reach.toFixed(1)}m ・ ガード ${Math.round(s.guard * 100)}%`}</div>` +
    (s.kind === 'melee' ? `<div class="skl">${DA.SKILL_ORDER.map(k => { const S = s.skills[k];
      const extra = k === 'dash' ? ` ・ ${S.dist.toFixed(1)}m ・ ${Math.round(s.dmg * S.dmgMul)}dmg` : k === 'spin' ? ` ・ ${Math.round(s.dmg * S.dmgMul)}dmg` : k === 'wave' ? ` ・ ${Math.round(s.dmg * S.dmgMul)}dmg` : '';
      return `<div><kbd>${S.key}</kbd><b>${S.name}</b><span>${S.desc}</span><em>待ち ${S.cd}秒${extra}</em></div>`; }).join('')}</div>` : '');

  $('pname').value = state.name;
  $('bots').value = state.bots; $('kills').value = state.killTarget; $('diff').value = state.difficulty;
  $('mode').value = state.mode || 'bots';
  $('rule').value = state.rule || 'ffa';
  if (![3, 5, 7, 10].includes(state.pointTarget)) state.pointTarget = 5; // 前の選択肢（1など）は5にする
  $('ptTarget').value = String(state.pointTarget);
  $('settings').classList.toggle('pointrule', state.rule === 'point');
  $('map').value = state.map || 'arena';
  // サーバーの欄：このページをサーバーから開いているなら、そのアドレスを最初から入れておく
  if (!state.server && /^https?:$/.test(location.protocol)) state.server = location.host;
  $('server').value = state.server || ''; $('room').value = state.room || 'room1';
  $('settings').classList.toggle('online', state.mode === 'online');
  $('settings').classList.toggle('practice', state.mode === 'practice');
  rebuildPreview();
}

$('loadout').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const cfg = state.loadout[slot];
  if (b.dataset.slot) slot = +b.dataset.slot;
  else if (b.dataset.type) {
    if (b.dataset.type !== cfg.type) state.loadout[slot] = Object.assign(DA.makeConfig(b.dataset.type, cfg.color), { sens: cfg.sens });
  } else if (b.dataset.shield) state.shield = b.dataset.shield;
  else if (b.dataset.part) cfg.parts[b.dataset.part] = b.dataset.opt;
  else if (b.dataset.color) cfg.color = b.dataset.color;
  else if (b.id === 'sensReset') cfg.sens = 1;
  else if (b.id === 'randomize') { state.loadout[slot] = Object.assign(DA.randomConfig(), { sens: cfg.sens }); }
  else if (b.id === 'go') return go();
  else return;
  save(); render();
});
// 感度スライダーは画面を作り直さずに反映する（ドラッグが途切れないように）
$('parts').addEventListener('input', e => {
  if (e.target.id !== 'sens') return;
  state.loadout[slot].sens = +e.target.value;
  $('sensVal').textContent = (+e.target.value).toFixed(2);
  save();
});
$('pname').addEventListener('input', e => { state.name = e.target.value.slice(0, 10); save(); });
$('bots').addEventListener('change', e => { state.bots = +e.target.value; save(); });
$('kills').addEventListener('change', e => { state.killTarget = +e.target.value; save(); });
$('diff').addEventListener('change', e => { state.difficulty = e.target.value; save(); });
$('map').addEventListener('change', e => { state.map = e.target.value; save(); });
$('rule').addEventListener('change', e => { state.rule = e.target.value; save(); $('settings').classList.toggle('pointrule', state.rule === 'point'); });
$('ptTarget').addEventListener('change', e => { state.pointTarget = +e.target.value; save(); });
$('mode').addEventListener('change', e => { state.mode = e.target.value; save(); $('settings').classList.toggle('online', state.mode === 'online'); $('settings').classList.toggle('practice', state.mode === 'practice'); });
$('server').addEventListener('input', e => { state.server = e.target.value.trim().slice(0, 120); save(); });
$('room').addEventListener('input', e => { state.room = e.target.value.trim().slice(0, 20); save(); });

function go() {
  $('loadout').style.display = 'none';
  DA.game.startMatch({ mode: state.rule === 'point' ? 'point' : 'dm', pointTarget: state.pointTarget || 5, map: state.map || 'arena', practice: state.mode === 'practice', teams: state.rule === 'team', online: state.mode === 'online' ? { server: state.server, room: state.room || 'room1' } : null,
    loadout: JSON.parse(JSON.stringify(state.loadout)), shield: state.shield, name: state.name.trim() || 'あなた', bots: state.bots, killTarget: state.killTarget, difficulty: state.difficulty });
}
function show() {
  DA.game.quitMatch();
  $('loadout').style.display = 'flex';
  render();
}
function rematch() {
  go();
}

$('resume').addEventListener('click', () => DA.game.setPaused(false));
$('toLoadout').addEventListener('click', show);
$('again').addEventListener('click', rematch);
$('toLoadout2').addEventListener('click', show);

render();
function setSens(i, v) { if (state.loadout[i]) { state.loadout[i].sens = v; save(); } }
DA.loadoutScreen = { show, state, setSens };
})(window.DA);
