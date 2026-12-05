// ステージの形をざっと検証する: npm run check
const M = require('../core.js');
let ok = true;
M.LEVELS.forEach((lv, i) => {
  const L = M.parse(lv), errs = [];
  if (lv.map.some(r => r.length !== L.w)) errs.push('行の長さが不揃い');
  if (!L.starts[0] || !L.starts[1]) errs.push('開始位置が足りない');
  if (L.exits.length !== 2) errs.push('出口は2つ必要');
  for (const g of 'XYZW') if (lv.map.join('').includes(g) && !lv.map.join('').includes(g.toLowerCase())) errs.push(g + ' の板がない');
  if (lv.map.join('').includes('L') && !lv.map.join('').includes('l')) errs.push('レバーがない');
  const m = (lv.map.join('').match(/m/g) || []).length;
  if (m !== L.lanes.length) errs.push('動く床の通り道が作れない');
  if (errs.length) ok = false;
  console.log(`${i + 1}. ${lv.name} (${L.w}×${L.h}) ${errs.length ? '✗ ' + errs.join(' / ') : '✓'}`);
});
process.exit(ok ? 0 : 1);
