// 全ステージが解けるか検証し、最短手数を表示する: node tools/solve.js
const M = require('../core.js');
let ok = true;
M.LEVELS.forEach((lv, i) => {
  const L = M.parse(lv);
  const ragged = lv.map.some(r => r.length !== L.w);
  const path = M.solve(L);
  if (!path || ragged) ok = false;
  console.log(`${i + 1}. ${lv.name}: ${path ? path.length + '手' : '解なし!'}${ragged ? ' (行の長さが不揃い)' : ''}`);
});
process.exit(ok ? 0 : 1);
