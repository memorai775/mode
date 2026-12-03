// ボットの思考：周りの状況から「入力」を作るだけ（プレイヤーと同じ入力形式）
(function (DA) {
'use strict';

const DIFF = {
  easy:   { turn: 3.5, aimErr: 0.09, react: 0.6, guardChance: 0.25, fireConf: 0.06, skill: 0.3 },
  normal: { turn: 6,   aimErr: 0.05, react: 0.35, guardChance: 0.5, fireConf: 0.05, skill: 0.6 },
  hard:   { turn: 10,  aimErr: 0.025, react: 0.18, guardChance: 0.8, fireConf: 0.035, skill: 1.0 },
};
const PREF_RANGE = { pistol: 13, rifle: 17, shotgun: 6, sniper: 30 };

const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

function createBrain(difficulty) {
  return {
    d: DIFF[difficulty] || DIFF.normal,
    target: null, retarget: 0, seenT: 0,
    strafe: Math.random() < 0.5 ? -1 : 1, strafeT: 0,
    wander: null, stuckT: 0, lastPos: null, unstickT: 0, forceNavT: 0,
    path: null, pathT: 0, pathGoal: null,
    guardHold: 0, noise: Math.random() * 100,
    inp: DA.emptyInput(), prevFire: false,
  };
}

function hasLOS(game, a, b) {
  return game.world.segHit(a.pos.x, a.eyeY, a.pos.z, b.pos.x, b.pos.y + 1.2, b.pos.z) == null;
}

// 経路に沿って goal へ進む入力を作る。進む向き（ヨー）を返す。経路がなければ null
function followPath(bot, B, game, goal, dt, inp) {
  B.pathT -= dt;
  if (!B.path || B.pathT <= 0 || !B.pathGoal || B.pathGoal.distanceTo(goal) > 3) {
    B.path = game.world.findPath(bot.pos, goal);
    B.pathT = 1.2 + Math.random() * 0.5;
    B.pathGoal = goal.clone();
  }
  const path = B.path;
  while (path && path.length && Math.hypot(path[0].x - bot.pos.x, path[0].z - bot.pos.z) < 0.8 && Math.abs(path[0].y - bot.pos.y) < 1) path.shift();
  if (!path || !path.length) return null;
  const wp = path[0];
  const dx = wp.x - bot.pos.x, dz = wp.z - bot.pos.z, dl = Math.max(0.01, Math.hypot(dx, dz));
  // 進む向き（ワールド）を、今の向きを基準にした前後・左右の入力に直す
  const sf = Math.sin(bot.yaw), cf = Math.cos(bot.yaw);
  inp.mz = (dx * -sf + dz * -cf) / dl;
  inp.mx = (dx * cf + dz * -sf) / dl;
  inp.sprint = true;
  return Math.atan2(-dx, -dz);
}

function think(bot, game, dt) {
  const B = bot.brain, d = B.d, inp = B.inp;
  inp.mx = 0; inp.mz = 0; inp.jump = false; inp.sprint = false; inp.fire = false; inp.alt = false; inp.reload = false; inp.switchTo = -1; inp.skill = null; inp.shield = false;
  inp.yaw = bot.yaw; inp.pitch = bot.pitch;
  B.noise += dt;
  B.forceNavT -= dt;

  // ---- 標的選び ----
  B.retarget -= dt;
  if (B.retarget <= 0 || !B.target || !B.target.alive) {
    B.retarget = 0.5 + Math.random() * 0.4;
    let best = null, bestScore = Infinity;
    for (const f of game.fighters) {
      if (f === bot || !f.alive || (game.teams && f.team === bot.team)) continue; // 味方は狙わない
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
  let navigating = false;
  B.stuckT += dt;
  if (B.stuckT > 0.8) {
    if (B.lastPos && B.lastPos.distanceTo(bot.pos) < 0.6 && B.wantMove) {
      B.forceNavT = 3;          // まっすぐ進めないなら経路探索に切り替える
      B.pathT = 0;
      if (B.wasNav) { B.unstickT = 0.5; B.strafe *= -1; }
    }
    B.lastPos = bot.pos.clone(); B.stuckT = 0;
  }

  let desiredYaw = bot.yaw, desiredPitch = 0;
  B.wantMove = true;

  // 拠点確保：近くで敵と戦っていないときは拠点へ向かう（見えている敵は撃ちながら）
  const goal = game.pointGoal;
  let goPoint = false;
  if (goal) {
    const td = t ? Math.hypot(t.pos.x - bot.pos.x, t.pos.z - bot.pos.z) : Infinity;
    const engaged = t && td < (bot.weapon.kind === 'melee' ? 9 : 18) && hasLOS(game, bot, t);
    goPoint = !engaged;
  }

  if (!t && !goPoint) {
    // 標的なし：うろつく
    if (!B.wander || B.wander.distanceTo(bot.pos) < 2) B.wander = game.world.randomWalkable();
    const y = followPath(bot, B, game, B.wander, dt, inp);
    if (y == null) B.wander = null; else { desiredYaw = y; navigating = true; }
  } else if (t) {
    const dx = t.pos.x - bot.pos.x, dz = t.pos.z - bot.pos.z;
    const dist = Math.hypot(dx, dz);
    const dy = t.pos.y - bot.pos.y;
    const los = hasLOS(game, bot, t);
    B.seenT = los ? B.seenT + dt : 0;

    // 距離で武器を持ち替え
    const kinds = bot.weapons.map(w => w.kind);
    const meleeSlot = kinds.indexOf('melee'), gunSlot = kinds.indexOf('gun');
    if (meleeSlot >= 0 && gunSlot >= 0) {
      if (bot.slot === gunSlot && dist < 5 && Math.abs(dy) < 1.5 && bot.weapon.type !== 'shotgun') inp.switchTo = meleeSlot;
      else if (bot.slot === meleeSlot && (dist > 11 || (Math.abs(dy) > 2 && los)) && bot.swingT < 0) inp.switchTo = gunSlot;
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

    // 見えない・高さが違う（近接）・引っかかった → 経路探索で近づく
    const needNav = !goPoint && (B.forceNavT > 0 || !los || (w.kind === 'melee' && Math.abs(dy) > 1.2));
    if (needNav) {
      const y = followPath(bot, B, game, t.pos, dt, inp);
      if (y != null) { navigating = true; if (!los) desiredYaw = y; }
    }

    if (w.kind === 'gun') {
      if (!navigating && los) {
        const pref = PREF_RANGE[w.type] || 15;
        inp.mz = dist > pref + 3 ? 1 : dist < pref - 4 ? -1 : 0;
        inp.mx = B.strafe * (w.type === 'sniper' ? 0.5 : 1);
      }
      if (los) {
        inp.alt = w.type === 'sniper' || (dist > 14 && w.type !== 'shotgun');
        if (B.seenT > d.react && facingErr < d.fireConf + w.aimSpread * 2 && dist < w.range) {
          if (w.auto) inp.fire = true;
          else inp.fire = !B.prevFire; // 単発は押して離す
        }
      } else if (bot.ammo[bot.slot] < w.mag * 0.5) inp.reload = true;
      if (bot.shield && los && t.weapon.kind === 'gun' && (bot.reloadT > 0 || (bot.hp < 45 && t.fireCd > 0))) {
        B.shieldHold = Math.max(B.shieldHold || 0, 0.6);
      }
      B.shieldHold = (B.shieldHold || 0) - dt;
      if (B.shieldHold > 0) { inp.shield = true; inp.fire = false; }
    } else {
      // 近接：ジグザグに詰めて斬る
      const reach = w.reach + 0.3;
      if (!navigating) {
        if (dist > reach) {
          inp.mz = 1; inp.sprint = dist > 4;
          inp.mx = dist > 5 ? B.strafe * 0.6 : 0;
        } else {
          inp.mx = B.strafe * 0.5;
          inp.mz = dist < reach * 0.6 ? -0.5 : 0;
        }
      }
      // 相手の攻撃を読んでガード
      const threat = t.alive && ((t.weapon.kind === 'melee' && t.swingT >= 0 && dist < t.weapon.reach + 1.2) ||
                                 (t.weapon.kind === 'gun' && t.fireCd > 0 && los && dist < 20 && t.weapon.dmg * t.weapon.pellets > 30));
      if (threat && B.guardHold <= 0 && bot.swingT < 0 && Math.random() < d.guardChance * dt * 8) B.guardHold = 0.35 + Math.random() * 0.4;
      B.guardHold -= dt;
      if (B.guardHold > 0) inp.alt = true;
      else if (dist <= reach && Math.abs(dy) < 1.5 && facingErr < 0.5 && B.seenT > d.react * 0.6 && !(t.guard && Math.random() < 0.6)) inp.fire = true;

      // ---- スキル ----
      const S = w.skills, cd = bot.skillCd, p = d.skill * dt;
      const near = game.fighters.filter(o => o !== bot && o.alive && o.pos.distanceTo(bot.pos) < reach + 0.5).length;
      if (B.guardHold <= 0 && B.seenT > d.react) {
        if (cd.dash <= 0 && los && Math.abs(dy) < 1 && dist > reach + 1 && dist < S.dash.dist * 0.9 && facingErr < 0.12 && Math.random() < p * 4) inp.skill = 'dash';
        else if (cd.spin <= 0 && (near >= 2 || (dist <= reach && Math.random() < p * 1.5))) inp.skill = 'spin';
        else if (cd.wave <= 0 && los && dist > 6 && dist < S.wave.range * 0.8 && facingErr < 0.08 && Math.random() < p * 1.5) inp.skill = 'wave';
      }
      // 撃たれている・斬られそうでガードしていないときは横へ回避
      // 高い所の相手へは跳躍で飛び乗る。撃たれそうなときも跳んでかわす
      if (!inp.skill && cd.leap <= 0) {
        if (dy > 1.5 && dy < 4.5 && dist < 6 && Math.random() < p * 6) { inp.skill = 'leap'; inp.mz = 1; }
        else if (threat && !inp.alt && t.weapon.kind === 'gun' && Math.random() < p * 2) inp.skill = 'leap';
      }
    }
  }
  if (goPoint) {
    const inside = Math.hypot(goal.x - bot.pos.x, goal.z - bot.pos.z) < goal.r * 0.75 && Math.abs(goal.y - bot.pos.y) < 1.5;
    if (inside) { inp.mz = 0; inp.mx = B.strafe * 0.4; inp.sprint = false; navigating = false; } // 円の中で左右に動いて守る
    else {
      B.goalV = B.goalV || new THREE.Vector3();
      B.goalV.set(goal.x, goal.y, goal.z);
      const y = followPath(bot, B, game, B.goalV, dt, inp);
      if (y != null) { navigating = true; if (!t || B.seenT <= 0) desiredYaw = y; }
    }
  }
  B.wasNav = navigating;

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
