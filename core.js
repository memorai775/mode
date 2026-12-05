// ふたりの迷宮 — ステージ・地形・進行管理（ブラウザとサーバーで共通）
(function (root) {
  // 凡例（1マス = 2m）
  //  #  壁                .  床
  //  1  あか の開始        2  あお の開始
  //  E  出口（ふたりとも出口に立てばクリア）
  //  x y z w  感圧板 — 誰かが乗っている間、同じ文字の大文字の扉が開く
  //  X Y Z W  扉
  //  R  あかの結界（あかだけ通れる）   B  あおの結界（あおだけ通れる）
  //  l  レバー（触れるたびに L の柵を開閉）   L  柵
  //  k  鍵（ふたりで共有）              D  鍵の扉（近づくと鍵を1つ使って開く）
  //  _  穴（落ちると直前の足場に戻る）
  //  =  細い平均台（穴の上に架かる）
  //  h  段差（高さ0.7m。ひとりで跳び乗れる）
  //  H  高い足場（高さ2m。相方を踏み台にしないと届かない）
  //  m  動く床（同じ列か行に続く穴の上を往復する）
  const LEVELS = [
    {
      name: 'かわりばんこ',
      hint: '板に乗っている間だけ、同じ印の扉が開く。ひとりでは通れない。',
      tips: [
        'あかが左の部屋の X の板に乗り、あおが X の扉を通る。',
        '真ん中の部屋で、あおが X の板に乗れば、あかも通れる。',
        '同じように Y の扉も、ひとりが板に乗ってもうひとりを通す。',
      ],
      map: [
        '###################',
        '#.....#.....#.....#',
        '#.1...X.....Y...E.#',
        '#.....#.....#.....#',
        '#.x...#.x.y.#.y.E.#',
        '#.2...#.....#.....#',
        '###################',
      ],
    },
    {
      name: 'とびこえろ',
      hint: '穴は助走をつけて跳ぶ。細い平均台は落ちないように。段差は跳び乗れる。',
      tips: [
        '上の通路の X の板にあかが乗ると、下の通路の X の扉が開く。',
        '先に出口の部屋に入ったあおが Y の板に乗れば、あかも入れる。',
        '平均台の上ではゆっくり。落ちても直前の足場に戻るだけ。',
      ],
      map: [
        '####################',
        '#1.._..h..=..x.Y.E.#',
        '################..y#',
        '#2.._..h..=....X.E.#',
        '####################',
      ],
    },
    {
      name: 'ふみ台',
      hint: '高い足場には、ひとりでは届かない。相方にしゃがんでもらい、背中に乗ろう。',
      tips: [
        'あかが高い足場の手前でしゃがむ。あおがその背中に跳び乗る。',
        'あかが立ち上がると、あおが持ち上がる。そこから高い足場へ跳ぶ。',
        '向こうの部屋のレバーで下の柵が開く。帰り道は X の扉を開けてもらおう。',
      ],
      map: [
        '#################',
        '#.......#.......#',
        '#.1.....X..x....#',
        '#.x.....#.......#',
        '#.2.....H....l..#',
        '#.......#.......#',
        '#####L###########',
        '####E.E##########',
        '#################',
      ],
    },
    {
      name: '動く床',
      hint: '大きな穴は跳べない。動く床が来るのを待って、タイミングよく乗ろう。',
      tips: [
        'ひとりが X の板に乗り、もうひとりが X の扉の向こうへ。',
        '動く床に乗って向こう岸へ。鍵とレバーを手に入れよう。',
        'レバーで下の通路の柵が開く。鍵で出口の扉を開けて、ふたりで脱出。',
      ],
      map: [
        '#####################',
        '#......#_________..k#',
        '#.1..x.Xm________...#',
        '#.2....#_________..l#',
        '#......###########.##',
        '#......L...........##',
        '####D################',
        '###E.E###############',
        '#####################',
      ],
    },
    {
      name: '大迷宮',
      hint: 'これまでの仕掛けが全部ある。誰が何をするか、先に話し合おう。',
      tips: [
        'あかが X の板に乗り、あおを通す。あおは堀を跳ぶか平均台を渡り、Z の板に乗ってあかを通す。',
        'ふたりで高い足場の前へ。踏み台で、ひとりが向こうの部屋へ。',
        '動く床で鍵とレバーを取りに行こう。レバーで柵が開き、鍵で出口の扉が開く。',
      ],
      map: [
        '#######################',
        '#.....#._...#.._____.k#',
        '#.1...X._...H.._____..#',
        '#..x..#._...#..m____..#',
        '#.2...Z.=...L.._____..#',
        '#.....#._.z.#.._____Bl#',
        '##############D########',
        '#############E.E#######',
        '#######################',
      ],
    },
  ];

  const TILE = 2;
  const PLATES = 'xyzw', GATES = 'XYZW';
  const NAMES = ['あか', 'あお'];

  function parse(level) {
    const rows = level.map;
    const h = rows.length, w = Math.max(...rows.map(r => r.length));
    const grid = [], starts = [], exits = [], keys = [], doors = [], lanes = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) {
        let c = rows[y][x] || '#';
        if (c === '1' || c === '2') { starts[+c - 1] = { x, y }; c = '.'; }
        if (c === 'E') exits.push({ x, y });
        if (c === 'k') keys.push({ x, y });
        if (c === 'D') doors.push({ x, y });
        row.push(c);
      }
      grid.push(row);
    }
    const isPit = (x, y) => grid[y] && (grid[y][x] === '_' || grid[y][x] === 'm');
    // 動く床の通り道: m から穴が続く方向へ
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (grid[y][x] !== 'm') continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let n = 0; while (isPit(x + dx * (n + 1), y + dy * (n + 1))) n++;
        if (n >= 2) { lanes.push({ x, y, dx, dy, n }); break; }
      }
    }
    return { w, h, grid, starts, exits, keys, doors, lanes, name: level.name, hint: level.hint, tips: level.tips || [] };
  }

  // 動く床の位置（マス単位の中心座標）。t は秒。
  function platformPos(lane, t) {
    const speed = 1.25;                 // マス/秒
    const travel = lane.n / speed, pause = 1.2, period = 2 * (travel + pause);
    let u = ((t % period) + period) % period, f;
    if (u < pause) f = 0;
    else if (u < pause + travel) f = (u - pause) / travel;
    else if (u < 2 * pause + travel) f = 1;
    else f = 1 - (u - 2 * pause - travel) / travel;
    const s = f * f * (3 - 2 * f) * lane.n;
    return { x: lane.x + .5 + lane.dx * s, y: lane.y + .5 + lane.dy * s };
  }

  // 扉が開いているか（world: 進行状態、pl: ふたりの位置[メートル]）
  function plateHeld(L, world, letter) { return world.held.includes(letter); }
  function occupied(pl, cx, cy) {
    return pl.some(p => p && Math.abs(p.x / TILE - (cx + .5)) < .5 + .16 && Math.abs(p.z / TILE - (cy + .5)) < .5 + .16);
  }
  function isOpen(L, world, pl, c, x, y) {
    if (GATES.includes(c)) return plateHeld(L, world, c.toLowerCase()) || occupied(pl, x, y);
    if (c === 'L') return world.lever || occupied(pl, x, y);
    if (c === 'D') { const i = L.doors.findIndex(d => d.x === x && d.y === y); return !!(world.opened & (1 << i)); }
    return true;
  }

  // 地形の高さ（メートル）。+Infinity は通れない、-Infinity は足場なし
  function tileTop(L, world, pl, who, x, y) {
    if (y < 0 || x < 0 || y >= L.h || x >= L.w) return Infinity;
    const c = L.grid[y][x];
    if (c === '#') return Infinity;
    if ('XYZWLD'.includes(c)) return isOpen(L, world, pl, c, x, y) ? 0 : Infinity;
    if (c === 'R') return who === 0 ? 0 : Infinity;
    if (c === 'B') return who === 1 ? 0 : Infinity;
    if (c === '_' || c === 'm' || c === '=') return -Infinity;
    if (c === 'h') return 0.7;
    if (c === 'H') return 2.0;
    return 0;
  }
  // 平均台の向き: 'x' 東西 / 'z' 南北
  function beamAxis(L, x, y) {
    const solid = (a, b) => !L.grid[b] || L.grid[b][a] === undefined || L.grid[b][a] === '#';
    return (!solid(x - 1, y) && !solid(x + 1, y)) ? 'x' : 'z';
  }

  // ---------- 進行管理（サーバー・ホスト・ローカルが持つ） ----------
  class World {
    constructor(li) { this.evId = 0; this.ev = []; this.epoch = 0; this.load(li || 0); }
    load(i, now) {
      i = Math.max(0, Math.min(LEVELS.length - 1, i | 0));
      this.li = i; this.L = parse(LEVELS[i]);
      this.got = 0; this.opened = 0; this.keys = 0; this.lever = false; this.held = [];
      this.cleared = false; this.clearTime = 0; this.t0 = now || Date.now();
      this.pl = this.L.starts.map(s => ({ x: (s.x + .5) * TILE, y: 0, z: (s.y + .5) * TILE, yaw: 0, cr: 0, mv: 0, air: 0 }));
      this.lastTile = [null, null]; this.lockMsg = [0, 0];
      this.epoch++; this.ver = (this.ver || 0) + 1;
    }
    say(to, text) { this.ev.push({ id: ++this.evId, to, text }); if (this.ev.length > 6) this.ev.shift(); this.ver++; }
    act(who, a) {
      if (typeof a !== 'string') return;
      if (a.startsWith('lv:')) { this.load(+a.slice(3)); this.say(-1, `ステージ${this.li + 1}「${this.L.name}」`); }
      else if (a === 'next') { this.load((this.li + 1) % LEVELS.length); this.say(-1, `ステージ${this.li + 1}「${this.L.name}」`); }
      else if (a === 'reset') { this.load(this.li); this.say(-1, `${NAMES[who]}がやり直しを選んだ`); }
    }
    // プレイヤーの位置を受け取り、仕掛けを更新する
    setPlayer(who, p, now) {
      if (who !== 0 && who !== 1 || !p) return;
      const num = v => (typeof v === 'number' && isFinite(v)) ? v : 0;
      this.pl[who] = { x: num(p.x), y: num(p.y), z: num(p.z), yaw: num(p.yaw), cr: p.cr ? 1 : 0, mv: p.mv ? 1 : 0, air: p.air ? 1 : 0 };
      this.update(now || Date.now());
    }
    update(now) {
      const L = this.L, before = JSON.stringify([this.got, this.opened, this.keys, this.lever, this.held, this.cleared]);
      const tiles = this.pl.map(p => ({ x: Math.floor(p.x / TILE), y: Math.floor(p.z / TILE), ground: p.y < 0.35 && !p.air }));
      const at = t => (L.grid[t.y] && L.grid[t.y][t.x]) || '#';
      this.held = [];
      tiles.forEach((t, who) => {
        const c = at(t);
        if (PLATES.includes(c) && t.ground && !this.held.includes(c)) this.held.push(c);
        const key = t.x + ',' + t.y, entered = this.lastTile[who] !== key;
        this.lastTile[who] = key;
        if (c === 'k') {
          const i = L.keys.findIndex(k => k.x === t.x && k.y === t.y);
          if (!(this.got & (1 << i))) { this.got |= 1 << i; this.keys++; this.say(-1, `${NAMES[who]}が鍵を手に入れた！（ふたりで共有）`); }
        }
        if (c === 'l' && entered) { this.lever = !this.lever; this.say(-1, this.lever ? 'ガコン…どこかの柵が開いた' : 'ガコン…どこかの柵が閉じた'); }
        // 鍵の扉: 隣接して近づいたら開く
        L.doors.forEach((d, i) => {
          if (this.opened & (1 << i)) return;
          const p = this.pl[who], dx = p.x / TILE - (d.x + .5), dz = p.z / TILE - (d.y + .5);
          const near = (Math.abs(dx) < .5 && Math.abs(dz) < .78) || (Math.abs(dz) < .5 && Math.abs(dx) < .78);
          if (!near) return;
          if (this.keys > 0) { this.keys--; this.opened |= 1 << i; this.say(-1, `${NAMES[who]}が鍵で扉を開けた`); }
          else if (now - this.lockMsg[who] > 4000) { this.lockMsg[who] = now; this.say(who, '鍵がかかっている。鍵を探そう'); }
        });
      });
      if (!this.cleared && tiles.every(t => at(t) === 'E' && t.ground)) {
        this.cleared = true; this.clearTime = now - this.t0; this.say(-1, '脱出成功！');
      }
      const after = JSON.stringify([this.got, this.opened, this.keys, this.lever, this.held, this.cleared]);
      if (before !== after) this.ver++;
    }
    snapshot(now) {
      const r = v => Math.round(v * 100) / 100;
      return {
        li: this.li, epoch: this.epoch, t0: this.t0, now: now || Date.now(), ver: this.ver,
        got: this.got, opened: this.opened, keys: this.keys, lever: this.lever, held: this.held,
        cleared: this.cleared, clearTime: this.clearTime, ev: this.ev,
        pl: this.pl.map(p => ({ x: r(p.x), y: r(p.y), z: r(p.z), yaw: r(p.yaw), cr: p.cr, mv: p.mv, air: p.air })),
      };
    }
  }

  const api = { LEVELS, TILE, NAMES, parse, platformPos, isOpen, tileTop, beamAxis, World };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Maze = api;
})(this);
