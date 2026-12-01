// ボットの思考：周りの状況から「入力」を作るだけ（プレイヤーと同じ入力形式）
(function (DA) {
'use strict';

const DIFF = {
  easy:   { turn: 3.5, aimErr: 0.09, react: 0.6, guardChance: 0.25, fireConf: 0.06 },
  normal: { turn: 6,   aimErr: 0.05, react: 0.35, guardChance: 0.5, fireConf: 0.05 },
  hard:   { turn: 10,  aimErr: 0.025, react: 0.18, guardChance: 0.8, fireConf: 0.035 },
};
const PREF_RANGE = { pistol: 13, rifle: 17, shotgun: 6, sniper: 30 };

const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

function createBrain(difficulty) {
  return {
    d: DIFF[difficulty] || DIFF.normal,
    target: null, retarget: 0, seenT: 0,
    strafe: Math.random() < 0.5 ? -1 : 1, strafeT: 0,
    wander: null, stuckT: 0, lastPos: null, unstickT: 0,
    guardHold: 0, noise: Math.random() * 100,
    inp: DA.emptyInput(), prevFire: false,
  };
}

function hasLOS(game, a, b) {
  return game.world.segHit(a.pos.x, a.eyeY, a.pos.z, b.pos.x, b.pos.y + 1.2, b.pos.z) == null;
}

function think(bot, game, dt) {
  const B = bot.brain, d = B.d, inp = B.inp;
  inp.mx = 0; inp.mz = 0; inp.jump = false; inp.sprint = false; inp.fire = false; inp.alt = false; inp.reload = false; inp.switchTo = -1;
  inp.yaw = bot.yaw; inp.pitch = bot.pitch;
  B.noise += dt;

  // ---- 標的選び ----
  B.retarget -= dt;
  if (B.retarget <= 0 || !B.target || !B.target.alive) {
    B.retarget = 0.5 + Math.random() * 0.4;
    let best = null, bestScore = Infinity;
    for (const f of game.fighters) {
      if (f === bot || !f.alive) continue;
      let s = f.pos.distanceTo(bot.pos);
      if (!hasLOS(game, bot, f)) s += 25;
      if (f === B.target) s -= 5; // 標的を頻繁に変えない
      if (s < bestScore) { bestScore = s; best = f; }
    }
    if (best !== B.target) B.seenT = 0;
    B.target = best;
  }
  const t = B.target;

  // ---- 引っかかり検出 ----
  B.stuckT += dt;
  if (B.stuckT > 0.8) {
    if (B.lastPos && B.lastPos.distanceTo(bot.pos) < 0.6 && B.wantMove) { B.unstickT = 0.8; B.strafe *= -1; }
    B.lastPos = bot.pos.clone(); B.stuckT = 0;
  }

  let desiredYaw = bot.yaw, desiredPitch = 0;
  B.wantMove = true;

  if (!t) {
    // 標的なし：うろつく
    if (!B.wander || B.wander.distanceTo(bot.pos) < 2) B.wander = new THREE.Vector3((Math.random() * 2 - 1) * 24, 0, (Math.random() * 2 - 1) * 24);
    desiredYaw = Math.atan2(-(B.wander.x - bot.pos.x), -(B.wander.z - bot.pos.z));
    inp.mz = 1;
  } else {
    const dx = t.pos.x - bot.pos.x, dz = t.pos.z - bot.pos.z;
    const dist = Math.hypot(dx, dz);
    const los = hasLOS(game, bot, t);
    B.seenT = los ? B.seenT + dt : 0;

    // 距離で武器を持ち替え
    const kinds = bot.weapons.map(w => w.kind);
    const meleeSlot = kinds.indexOf('melee'), gunSlot = kinds.indexOf('gun');
    if (meleeSlot >= 0 && gunSlot >= 0) {
      if (bot.slot === gunSlot && dist < 5 && bot.weapon.type !== 'shotgun') inp.switchTo = meleeSlot;
      else if (bot.slot === meleeSlot && dist > 11 && bot.swingT < 0) inp.switchTo = gunSlot;
    }
    const w = bot.weapon;

    // 狙い：未来位置を少し予測し、ゆらぎを加える
    const lead = w.kind === 'gun' ? dist / w.speed : 0;
    const tx = t.pos.x + t.vel.x * lead, tz = t.pos.z + t.vel.z * lead;
    const err = d.aimErr * (1 + Math.hypot(t.vel.x, t.vel.z) * 0.08);
    desiredYaw = Math.atan2(-(tx - bot.pos.x), -(tz - bot.pos.z)) + Math.sin(B.noise * 1.7) * err;
    const aimY = t.pos.y + (w.kind === 'gun' ? 1.25 : 1.0);
    desiredPitch = Math.atan2(aimY - bot.eyeY, Math.max(0.5, dist)) + Math.cos(B.noise * 1.3) * err * 0.6;
    const facingErr = Math.abs(angDiff(desiredYaw, bot.yaw));

    B.strafeT -= dt;
    if (B.strafeT <= 0) { B.strafeT = 0.8 + Math.random() * 1.5; if (Math.random() < 0.5) B.strafe *= -1; }

    if (w.kind === 'gun') {
      const pref = PREF_RANGE[w.type] || 15;
      if (!los) { inp.mz = 1; inp.sprint = dist > 10; }
      else {
        inp.mz = dist > pref + 3 ? 1 : dist < pref - 4 ? -1 : 0;
        inp.mx = B.strafe * (w.type === 'sniper' ? 0.5 : 1);
        inp.alt = w.type === 'sniper' || (dist > 14 && w.type !== 'shotgun');
        if (B.seenT > d.react && facingErr < d.fireConf + w.aimSpread * 2 && dist < w.range) {
          if (w.auto) inp.fire = true;
          else inp.fire = !B.prevFire; // 単発は押して離す
        }
      }
      if (!los && bot.ammo[bot.slot] < w.mag * 0.5) inp.reload = true;
    } else {
      // 近接：ジグザグに詰めて斬る
      const reach = w.reach + 0.3;
      if (dist > reach) {
        inp.mz = 1; inp.sprint = dist > 4;
        inp.mx = los && dist > 5 ? B.strafe * 0.6 : 0;
      } else {
        inp.mx = B.strafe * 0.5;
        inp.mz = dist < reach * 0.6 ? -0.5 : 0;
      }
      // 相手の斬撃を読んでガード
      const threat = t.alive && ((t.weapon.kind === 'melee' && t.swingT >= 0 && dist < t.weapon.reach + 1.2) ||
                                 (t.weapon.kind === 'gun' && t.fireCd > 0 && los && dist < 20 && t.weapon.dmg * t.weapon.pellets > 30));
      if (threat && B.guardHold <= 0 && bot.swingT < 0 && Math.random() < d.guardChance * dt * 8) B.guardHold = 0.35 + Math.random() * 0.4;
      B.guardHold -= dt;
      if (B.guardHold > 0) inp.alt = true;
      else if (dist <= reach && facingErr < 0.5 && B.seenT > d.react * 0.6 && !(t.guard && Math.random() < 0.6)) inp.fire = true;
    }
    if (t.pos.y > bot.pos.y + 0.8 && dist < 6) inp.jump = Math.random() < 0.05;
  }

  if (B.unstickT > 0) { B.unstickT -= dt; inp.mx = B.strafe; inp.mz = 0.3; inp.jump = Math.random() < 0.1; }

  // 旋回速度の制限
  const turn = d.turn * dt;
  inp.yaw = bot.yaw + Math.max(-turn, Math.min(turn, angDiff(desiredYaw, bot.yaw)));
  inp.pitch = bot.pitch + Math.max(-turn, Math.min(turn, desiredPitch - bot.pitch));
  inp.firePressed = inp.fire && !B.prevFire;
  B.prevFire = inp.fire;
  return inp;
}

DA.AI = { createBrain, think, DIFF };
})(window.DA);
