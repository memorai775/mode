// ファイター：プレイヤーもボットも同じクラス。毎フレーム「入力」を受け取って動く。
// 将来の対人戦では、ネット越しのプレイヤーの入力をここに渡せばよい。
(function (DA) {
'use strict';

const WALK = 6, RUN = 9.5, JUMP = 7, GRAVITY = 20;
const RADIUS = 0.42, HEIGHT = 1.85, EYE = 1.6;
const MAX_HP = 100;
const SWITCH_TIME = 0.35;
const PARRY_WINDOW = 0.22;
// 斬撃の進み具合：構え → 斬り → 戻し
const SWING_HIT = 0.4;

function emptyInput() {
  return { mx: 0, mz: 0, jump: false, sprint: false, fire: false, firePressed: false, alt: false, reload: false, switchTo: -1, yaw: 0, pitch: 0, skill: null, shield: false };
}

class Fighter {
  constructor({ id, name, color, loadout, isBot, shield }) {
    this.id = id; this.name = name; this.color = color; this.isBot = !!isBot;
    this.setShield(shield);
    this.setLoadout(loadout);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.kills = 0; this.deaths = 0;
    this.alive = false; this.respawnT = 0;
    this.reset();
  }

  setLoadout(loadout) {
    this.loadout = loadout;
    this.weapons = loadout.map(DA.buildStats);
    this.ammo = this.weapons.map(w => w.mag || 0);
  }

  setShield(type) {
    this.shieldType = DA.SHIELDS[type] ? type : 'none';
    this.shield = this.shieldType === 'none' ? null : DA.SHIELDS[this.shieldType];
  }

  reset() {
    this.hp = MAX_HP;
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.slot = 0;
    this.ammo = this.weapons.map(w => w.mag || 0);
    this.fireCd = 0; this.reloadT = 0; this.switchT = 0;
    this.swingT = -1; this.swingHit = false; this.swingCount = 0; this.swingDur = 0.5; this.swingKind = 'normal';
    this.skillCd = { dash: 0, spin: 0, wave: 0, leap: 0 };
    this.dashT = 0; this.dashDir = new THREE.Vector3(); this.dashHits = new Set(); this.skillVel = 0;
    this.guard = false; this.guardT = 0;
    this.staggerT = 0; this.aiming = false; this.recoil = 0;
    this.regenT = 0; this.invulnT = 1.2;
    this.walkT = 0;
  }

  get weapon() { return this.weapons[this.slot]; }
  get eyeY() { return this.pos.y + EYE; }
  forward(out) { return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)); }

  step(dt, inp, game) {
    if (!this.alive) return;
    this.yaw = inp.yaw; this.pitch = Math.max(-1.5, Math.min(1.5, inp.pitch));

    this.fireCd -= dt; this.switchT -= dt; this.staggerT -= dt; this.invulnT -= dt;
    for (const k in this.skillCd) this.skillCd[k] -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 6);

    // 武器の持ち替え
    if (inp.switchTo >= 0 && inp.switchTo !== this.slot && inp.switchTo < this.weapons.length && this.swingT < 0 && this.dashT <= 0) { // 突進中は持ち替えない
      this.slot = inp.switchTo; this.switchT = SWITCH_TIME; this.reloadT = 0; this.guard = false; this.aiming = false;
      game.onSwitch(this);
    }
    const w = this.weapon;
    const canAct = this.switchT <= 0 && this.staggerT <= 0;

    // ---- 移動 ----
    const sf = Math.sin(this.yaw), cf = Math.cos(this.yaw);
    let mx = -sf * inp.mz + cf * inp.mx, mz = -cf * inp.mz - sf * inp.mx;
    const ml = Math.hypot(mx, mz);
    let speed = 0;
    if (ml > 0) {
      mx /= ml; mz /= ml;
      speed = (inp.sprint && !this.aiming && !this.guard && inp.mz > 0 ? RUN : WALK) * w.move;
      if (this.shield) speed *= this.shield.move;
      if (this.guard) speed *= this.shield ? this.shield.guardMove : 0.55;
      if (this.aiming) speed *= 0.6;
      if (this.staggerT > 0) speed *= 0.35;
    }
    if (this.dashT > 0) {
      this.vel.x = this.dashDir.x * this.skillVel; this.vel.z = this.dashDir.z * this.skillVel;
      this.dashT -= dt; game.dashStrike(this);
      if (this.dashT <= 0) { this.vel.x *= 0.25; this.vel.z *= 0.25; }
    } else {
      const accel = this.onGround ? 14 : 3;
      const k = Math.min(1, accel * dt);
      this.vel.x += (mx * speed - this.vel.x) * k;
      this.vel.z += (mz * speed - this.vel.z) * k;
    }
    if (inp.jump && this.onGround && this.staggerT <= 0) { this.vel.y = JUMP; this.onGround = false; }
    this.vel.y -= GRAVITY * dt;

    const world = game.world;
    const wasGround = this.onGround;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    world.pushOut(this.pos, RADIUS, this.pos.y);
    this.pos.y += this.vel.y * dt;
    if (world.ceilingAt) { // 屋根や2階の床に頭をぶつけたら止まる
      const ceil = world.ceilingAt(this.pos.x, this.pos.z, RADIUS * 0.7, this.pos.y - this.vel.y * dt);
      if (this.pos.y + HEIGHT > ceil) { this.pos.y = ceil - HEIGHT; if (this.vel.y > 0) this.vel.y = 0; }
    }
    const gy = world.groundAt(this.pos.x, this.pos.z, RADIUS * 0.7, this.pos.y);
    if (this.pos.y <= gy) { this.pos.y = gy; this.vel.y = 0; this.onGround = true; }
    else if (wasGround && this.vel.y <= 0 && this.pos.y - gy < 0.6) { this.pos.y = gy; this.vel.y = 0; this.onGround = true; } // 坂や段差を下るときは地面に吸着
    else this.onGround = false;
    const lim = world.ARENA - 1 - RADIUS;
    this.pos.x = Math.max(-lim, Math.min(lim, this.pos.x));
    this.pos.z = Math.max(-lim, Math.min(lim, this.pos.z));
    this.walkT += dt * Math.hypot(this.vel.x, this.vel.z) * 1.6;

    // ---- ガード（剣は右クリック、盾があれば V でも。銃のときは盾だけで受ける） ----
    const wantGuard = canAct && this.swingT < 0 && this.dashT <= 0 &&
      ((w.kind === 'melee' && inp.alt) || (this.shield && inp.shield));
    if (wantGuard && !this.guard) this.guardT = 0;
    this.guard = !!wantGuard;
    if (this.guard) this.guardT += dt;

    // ---- 武器 ----
    if (w.kind === 'gun') {
      this.aiming = inp.alt && canAct && !this.guard;
      if (this.reloadT > 0) {
        this.reloadT -= dt;
        if (this.reloadT <= 0) this.ammo[this.slot] = w.mag;
      } else if (inp.reload && this.ammo[this.slot] < w.mag && canAct) {
        this.startReload(game);
      }
      const wantFire = w.auto ? inp.fire : inp.firePressed;
      if (wantFire && canAct && !this.guard && this.fireCd <= 0 && this.reloadT <= 0) {
        if (this.ammo[this.slot] <= 0) { this.startReload(game); }
        else {
          this.ammo[this.slot]--;
          this.fireCd = w.rate;
          this.recoil = Math.min(1.5, this.recoil + w.recoil);
          game.fireGun(this);
          if (this.ammo[this.slot] === 0) this.startReload(game);
        }
      }
    } else {
      this.aiming = false;
      const busy = this.swingT >= 0 || this.dashT > 0;
      // ---- スキル ----
      const sk = inp.skill;
      if (sk && w.skills && canAct && this.skillCd[sk] <= 0 && !(busy && sk !== 'leap')) {
        const S = w.skills[sk];
        this.skillCd[sk] = S.cd;
        this.guard = false;
        if (sk === 'dash') {
          this.dashDir.set(-sf, 0, -cf); this.dashT = S.time; this.skillVel = S.dist / S.time; this.dashHits.clear();
          game.onSkill(this, sk);
        } else if (sk === 'leap') {
          // 真上へ大きく跳ぶ。振っている途中でも出せる（跳び斬り）
          this.vel.y = Math.max(this.vel.y, Math.sqrt(2 * GRAVITY * S.height));
          this.onGround = false;
          this.invulnT = Math.max(this.invulnT, S.iframe);
          game.onSkill(this, sk);
        } else { // 回転斬り・飛ぶ斬撃は「特別な一振り」
          this.startSwing(w, sk, game);
        }
      } else if ((inp.firePressed || inp.fire) && canAct && !busy && !this.guard) {
        this.startSwing(w, 'normal', game);
        // 踏み込み
        this.vel.x += -sf * w.lunge; this.vel.z += -cf * w.lunge;
      }
      if (this.swingT >= 0) {
        this.swingT += dt;
        if (!this.swingHit && this.swingT >= this.swingDur * SWING_HIT) {
          this.swingHit = true;
          game.meleeStrike(this);
          if (this.swingKind === 'wave') game.launchWave(this);
        }
        if (this.swingT >= this.swingDur) { this.swingT = -1; this.swingKind = 'normal'; }
      }
    }

    // 自然回復
    this.regenT += dt;
    if (this.regenT > 4 && this.hp < MAX_HP) this.hp = Math.min(MAX_HP, this.hp + 12 * dt);
  }

  // 今撃ったときの弾のブレ（ラジアン）。止まる < 歩く < 走る、空中はさらに大きい。構えると小さい
  spreadNow() {
    const w = this.weapon;
    if (w.kind !== 'gun') return 0;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const move = sp < 1 ? 1 : sp > WALK * 1.15 ? 2 : 1.5;
    const air = this.onGround ? 1 : 2;
    return (this.aiming ? w.aimSpread : w.spread) * move * air;
  }

  startSwing(w, kind, game) {
    this.swingT = 0; this.swingHit = false; this.swingCount++;
    this.swingKind = kind;
    this.swingDur = w.swing * (kind === 'spin' ? w.skills.spin.durMul : 1);
    game.onSwing(this);
  }

  startReload(game) {
    if (this.reloadT > 0) return;
    this.reloadT = this.weapon.reload;
    game.onReload(this);
  }

  // 斬撃の進み具合 0〜1（振っていなければ -1）
  get swingFrac() { return this.swingT < 0 ? -1 : this.swingT / this.swingDur; }
  get parrying() { return this.guard && this.guardT < (this.shield ? this.shield.parry : PARRY_WINDOW); }
  // ガードで防げる正面の広さ（向きの内積のしきい値）
  get guardArc() { return this.shield ? this.shield.arc : 0.4; }
  // ガードで減らせる割合。kind: 'melee' | 'wave' | 'bullet'
  guardReduce(kind) {
    const w = this.weapon, s = this.shield;
    if (kind === 'bullet') return s ? s.bullet : (w.kind === 'melee' ? w.guard * 0.75 : 0);
    if (w.kind === 'melee') return Math.min(0.95, w.guard + (s ? s.add : 0));
    return s ? s.guard : 0;
  }
}

Object.assign(DA, { Fighter, emptyInput, FIGHTER: { RADIUS, HEIGHT, EYE, MAX_HP, WALK, RUN, SWING_HIT } });
})(window.DA);
