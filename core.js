// ふたりの迷宮 — ルールとステージ定義（ブラウザとNode両方で使う）
(function (root) {
  // 凡例
  //  #  壁            .  床
  //  1  あか の開始    2  あお の開始
  //  E  出口（ふたりとも出口に立てばクリア）
  //  x y z w  感圧板 — 踏まれている間、同じ文字の大文字の扉が開く
  //  X Y Z W  扉     — 自分が踏んでいる板では開かない（相方が必要）
  //  R  あかの床（あかだけ通れる）   B  あおの床（あおだけ通れる）
  //  l  レバー（踏むたびに L の柵を開閉）   L  柵
  //  k  鍵（ふたりで共有）            D  鍵の扉（鍵を1つ使って永久に開く）
  const LEVELS = [
    {
      name: 'かわりばんこ',
      hint: '板を踏んでいる間だけ、同じ印の扉が開く。自分が踏んでいる板の扉は通れない。',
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
      name: 'あかの床',
      hint: '赤く光る床は、あかだけが通れる。あおの道は、あかが開く。',
      map: [
        '#################',
        '#.....#.....#...#',
        '#.1...R..y..#.E.#',
        '#.....R.....X.E.#',
        '#.2...#.....#...#',
        '###Y###########.#',
        '#..........x....#',
        '#################',
      ],
    },
    {
      name: '鍵とレバー',
      hint: 'レバーは踏むたびに柵を開け閉めする。鍵はふたりで共有。',
      map: [
        '###################',
        '#.....#.....#.....#',
        '#.1...D...y.L...E.#',
        '#.....#.....#.....#',
        '#..x..#RRRRR#.....#',
        '#BBBBB#.....#.....#',
        '#.....#..k..#.....#',
        '#.2...X..l..Y...E.#',
        '#.....#.....#.....#',
        '###################',
      ],
    },
    {
      name: 'すれちがい',
      hint: 'ふたりは同じマスに立てない。中の板を誰が踏み、誰が遠回りするか。',
      map: [
        '###############',
        '#E#.........#E#',
        '#.#.#######.#.#',
        '#yX.#..x..#.Y.#',
        '###.#.###.#.###',
        '#...R.###.B...#',
        '#.###########.#',
        '#.....1.2.....#',
        '###############',
      ],
    },
    {
      name: '四つの部屋',
      hint: 'すべての仕掛けが登場。全体を見渡して、順番を話し合おう。',
      map: [
        '#####################',
        '#.......#.....#.....#',
        '#.1..........k#..l..#',
        '#.......#.....#.....#',
        '#...y...#BBBBB#RRRRR#',
        '##Y######.....#.....#',
        '#.......#..z..D.....#',
        '#.......#######.....#',
        '#.2.....Z...........#',
        '#..y....#####L#######',
        '#.......#...........#',
        '#.......#.....E.E...#',
        '#####################',
      ],
    },
  ];

  const PLATES = 'xyzw';
  const GATES = 'XYZW';

  function parse(level) {
    const rows = level.map;
    const h = rows.length, w = Math.max(...rows.map(r => r.length));
    const grid = [];
    const starts = [];
    const exits = [];
    const keys = [], doors = [];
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
    return { w, h, grid, starts, exits, keys, doors, name: level.name, hint: level.hint };
  }

  function initialState(L) {
    return {
      p: L.starts.map(s => ({ x: s.x, y: s.y })),
      keys: 0,          // 所持中の鍵の数
      got: 0,           // 取得済みの鍵 (bitmask)
      opened: 0,        // 開いた鍵扉 (bitmask)
      lever: false,     // L の柵が開いているか
      moves: 0,
    };
  }

  function plateHeld(L, st, letter, ignore) {
    for (let i = 0; i < st.p.length; i++) {
      if (i === ignore) continue;
      const q = st.p[i];
      if (L.grid[q.y][q.x] === letter) return true;
    }
    return false;
  }

  // 描画用: 扉が開いて見えるか
  function gateOpen(L, st, c, x, y) {
    if (GATES.includes(c)) {
      if (plateHeld(L, st, c.toLowerCase(), -1)) return true;
    } else if (c === 'L') {
      if (st.lever) return true;
    } else if (c === 'D') {
      const i = L.doors.findIndex(d => d.x === x && d.y === y);
      if (st.opened & (1 << i)) return true;
    } else return true;
    return st.p.some(q => q.x === x && q.y === y);
  }

  // 移動を試す。成功すれば新しい状態、失敗すれば {blocked: 理由}
  function tryMove(L, st, who, dx, dy) {
    const me = st.p[who];
    const nx = me.x + dx, ny = me.y + dy;
    if (nx < 0 || ny < 0 || nx >= L.w || ny >= L.h) return { blocked: 'wall' };
    const c = L.grid[ny][nx];
    if (c === '#') return { blocked: 'wall' };
    const other = st.p[1 - who];
    if (other.x === nx && other.y === ny) return { blocked: 'player' };
    if (c === 'R' && who !== 0) return { blocked: 'color' };
    if (c === 'B' && who !== 1) return { blocked: 'color' };
    let keys = st.keys, got = st.got, opened = st.opened, lever = st.lever;
    if (GATES.includes(c)) {
      if (!plateHeld(L, st, c.toLowerCase(), who)) {
        return { blocked: plateHeld(L, st, c.toLowerCase(), -1) ? 'self' : 'gate' };
      }
    }
    if (c === 'L' && !lever) return { blocked: 'gate' };
    if (c === 'D') {
      const i = L.doors.findIndex(d => d.x === nx && d.y === ny);
      if (!(opened & (1 << i))) {
        if (keys <= 0) return { blocked: 'lock' };
        keys--; opened |= 1 << i;
      }
    }
    if (c === 'k') {
      const i = L.keys.findIndex(k => k.x === nx && k.y === ny);
      if (!(got & (1 << i))) { got |= 1 << i; keys++; }
    }
    if (c === 'l') lever = !lever;
    const p = st.p.map((q, i) => (i === who ? { x: nx, y: ny } : { x: q.x, y: q.y }));
    return { state: { p, keys, got, opened, lever, moves: st.moves + 1 }, tile: c };
  }

  function solved(L, st) {
    return st.p.every(q => L.grid[q.y][q.x] === 'E');
  }


  // 幅優先探索で最短手順を求める（ヒントと最短手数の表示に使う）
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const skey = s => s.p[0].x + ',' + s.p[0].y + ',' + s.p[1].x + ',' + s.p[1].y + ',' + s.keys + ',' + s.got + ',' + s.opened + ',' + (+s.lever);
  function solve(L, start) {
    const s0 = start || initialState(L);
    const seen = new Map([[skey(s0), null]]);
    let q = [s0];
    while (q.length) {
      const nq = [];
      for (const s of q) {
        if (solved(L, s)) {
          const path = [];
          let k = skey(s);
          while (seen.get(k)) { const e = seen.get(k); path.unshift(e.move); k = e.prev; }
          return path;
        }
        const ks = skey(s);
        for (let who = 0; who < 2; who++) for (const [dx, dy] of DIRS) {
          const r = tryMove(L, s, who, dx, dy);
          if (!r.state) continue;
          const k = skey(r.state);
          if (!seen.has(k)) { seen.set(k, { prev: ks, move: { who, dx, dy } }); nq.push(r.state); }
        }
      }
      q = nq;
    }
    return null;
  }

  // ---------- 対戦卓（サーバー・ホスト・ローカル共通の進行管理） ----------
  const DV = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // 北 東 南 西
  const NAMES = ['あか', 'あお'];
  const BLOCK_MSG = {
    self: '自分で踏んでいる板の扉は通れない。相方に踏んでもらおう',
    gate: '扉は閉まっている。同じ印の板を誰かが踏めば開く',
    lock: '鍵がかかっている。鍵を探そう',
    player: '相方がいて進めない',
  };
  function startFace(L, q) {
    let best = 0, bl = -1;
    DV.forEach(([dx, dy], d) => {
      let n = 0, x = q.x + dx, y = q.y + dy;
      while (L.grid[y] && L.grid[y][x] && L.grid[y][x] !== '#') { n++; x += dx; y += dy; }
      if (n > bl) { bl = n; best = d; }
    });
    return best;
  }
  class Game {
    constructor(li) { this.ver = 0; this.evId = 0; this.ev = []; this.load(li || 0); }
    load(i) {
      i = Math.max(0, Math.min(LEVELS.length - 1, i | 0));
      this.li = i; this.L = parse(LEVELS[i]); this.st = initialState(this.L);
      this.face = this.st.p.map(q => startFace(this.L, q));
      this.hist = []; this.cleared = false; this.hintMove = null;
      const path = solve(this.L); this.shortest = path ? path.length : null;
      this.ver++;
    }
    say(to, text, extra) {
      this.ev.push(Object.assign({ id: ++this.evId, to, text }, extra || {}));
      if (this.ev.length > 6) this.ev.shift();
    }
    // a: f 前 / b 後 / l 左 / r 右 / undo / reset / hint / next / lv:<n>
    act(who, a) {
      if (who !== 0 && who !== 1) return;
      if (typeof a !== 'string') return;
      if (a.startsWith('lv:')) { this.load(+a.slice(3)); this.say(-1, `ステージ${this.li + 1}「${this.L.name}」`); return; }
      if (a === 'next') { this.load((this.li + 1) % LEVELS.length); this.say(-1, `ステージ${this.li + 1}「${this.L.name}」`); return; }
      if (a === 'reset') { this.load(this.li); this.say(-1, `${NAMES[who]}がやり直しを選んだ`); return; }
      if (a === 'undo') {
        const h = this.hist.pop(); if (!h) return;
        this.st = h.st; this.face = h.face; this.cleared = false; this.hintMove = null; this.ver++;
        this.say(-1, `${NAMES[who]}が1手もどした`); return;
      }
      if (this.cleared) return;
      if (a === 'hint') {
        const path = solve(this.L, this.st);
        if (!path) { this.say(-1, 'この状態からは脱出できない。1手もどそう'); return; }
        const m = path[0]; this.hintMove = m;
        const d = DV.findIndex(([x, y]) => x === m.dx && y === m.dy);
        const rel = (d - this.face[m.who] + 4) % 4;
        const how = ['前へ進む', '右を向いて前へ進む', '後ろへ下がる', '左を向いて前へ進む'][rel];
        this.say(-1, `ヒント: ${NAMES[m.who]} が ${how}（残り最短 ${path.length}手）`); this.ver++;
        return;
      }
      if (a === 'l' || a === 'r') {
        this.face = this.face.slice(); this.face[who] = (this.face[who] + (a === 'l' ? 3 : 1)) % 4;
        this.hintMove = null; this.ver++; return;
      }
      if (a !== 'f' && a !== 'b') return;
      const d = (this.face[who] + (a === 'b' ? 2 : 0)) % 4, [dx, dy] = DV[d];
      const r = tryMove(this.L, this.st, who, dx, dy);
      if (!r.state) {
        let text = '';
        if (r.blocked === 'color') text = this.L.grid[this.st.p[who].y + dy][this.st.p[who].x + dx] === 'R' ? '赤い床はあかだけが通れる' : '青い床はあおだけが通れる';
        else if (r.blocked !== 'wall') text = BLOCK_MSG[r.blocked];
        this.say(who, text, { bump: [dx, dy] }); this.ver++;
        return;
      }
      this.hist.push({ st: this.st, face: this.face.slice() });
      if (this.hist.length > 500) this.hist.shift();
      const prev = this.st; this.st = r.state; this.hintMove = null;
      const t = r.tile;
      if (t === 'k') this.say(-1, `${NAMES[who]}が鍵を手に入れた！（ふたりで共有）`);
      if (t === 'l') this.say(-1, this.st.lever ? 'ガコン…どこかの柵が開いた' : 'ガコン…どこかの柵が閉じた');
      if (t === 'D' && this.st.opened !== prev.opened) this.say(-1, `${NAMES[who]}が鍵で扉を開けた`);
      if ('xyzw'.includes(t)) this.say(who, t.toUpperCase() + ' の板を踏んだ。同じ印の扉が開いている');
      if (solved(this.L, this.st)) { this.cleared = true; this.say(-1, '脱出成功！'); }
      else if (t === 'E') this.say(who, '出口に着いた。相方を待とう');
      this.ver++;
    }
    snapshot() {
      return { li: this.li, st: this.st, face: this.face, cleared: this.cleared, shortest: this.shortest, hint: this.hintMove, ev: this.ev, ver: this.ver };
    }
  }

  const api = { LEVELS, parse, initialState, tryMove, gateOpen, plateHeld, solved, solve, Game, DV, NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Maze = api;
})(this);
