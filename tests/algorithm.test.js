/**
 * algorithm.test.js —— 算法模块单元测试
 * 负责人：开发A（算法工程师）
 *
 * 测试对象：js/algorithm.js 暴露的 6 个 API（见 docs/api-contract.md）
 * 运行方式（无测试框架，零依赖）：
 *   node tests/algorithm.test.js
 *
 * 覆盖范围：
 *   - minWeighings：理论下界、边界值（M(k) 与 M(k)+1）、非法输入
 *   - buildSignatures：数量、取值范围、列平衡、唯一性、无全零、无互为相反数
 *   - selectBalancedSubset：N=M(k) 直通、任意 N 的严格列平衡、可区分性、
 *     M(k)-1/M(k)-2 困难边界、确定性、契约外输入降级
 *   - getWeighings：左右盘严格相等、每个球恰好归属一处、分组与签名一致
 *   - solve：穷举所有 2N 种假球情形、不可能序列/非法输入返回 null
 *   - 端到端：完整求解流程对多种 N 全部正确
 *   - 边界与健壮性：k=6 大签名集、大 N 性能、确定性、非法输入
 *
 * 注意：严格列平衡（每列 +1 与 -1 数量相等）是物理正确性的硬性要求——
 * 若两盘真实球数不等，天平倾斜由球数差主导，观察结果不再等于 ±签名。
 */

'use strict';

const {
  minWeighings,
  buildSignatures,
  selectBalancedSubset,
  getWeighings,
  solve,
  analyzePrefix,
} = require('../js/algorithm.js');

/* ---------- 极简测试框架 ---------- */
let passed = 0, failed = 0;
const failures = [];

function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; failures.push(msg); console.error('  ✗ ' + msg); }
}
function assertEq(actual, expected, msg) {
  assert(actual === expected, `${msg}（期望 ${expected}，实际 ${actual}）`);
}
function section(name) { console.log('\n■ ' + name); }

/* ---------- 工具 ---------- */
const key = v => v.join(',');
const negKey = v => v.map(x => -x).join(',');

function colSums(sigs) {
  if (sigs.length === 0) return [];
  return sigs[0].map((_, j) => sigs.reduce((s, r) => s + r[j], 0));
}

/* ============================================================
 * 1. minWeighings
 * ============================================================ */
section('1. minWeighings —— 最少称量次数');

// 典型值
assertEq(minWeighings(3), 2, 'N=3 需 2 次');
assertEq(minWeighings(12), 3, 'N=12 需 3 次');
assertEq(minWeighings(13), 4, 'N=13 需 4 次');

// 边界值：M(k) = (3^k - 3)/2 与 M(k)+1 的跳变点
const boundary = [[3, 2], [4, 3], [12, 3], [13, 4], [39, 4], [40, 5], [120, 5], [121, 6]];
for (const [N, k] of boundary) {
  assertEq(minWeighings(N), k, `边界 N=${N} 需 ${k} 次`);
}

// 一般性质：k 应满足 (3^(k-1)-3)/2 < N <= (3^k-3)/2
for (const N of [5, 7, 20, 50, 100, 200, 500]) {
  const k = minWeighings(N);
  assert(
    (Math.pow(3, k) - 3) / 2 >= N && (Math.pow(3, k - 1) - 3) / 2 < N,
    `N=${N} 的 k=${k} 满足信息论下界`
  );
}

// 非法输入
assertEq(minWeighings(0), 0, 'N=0 返回 0');
assertEq(minWeighings(1), 0, 'N=1 返回 0');
assertEq(minWeighings(2), 0, 'N=2 返回 0（无法判定，契约外）');

/* ============================================================
 * 2. buildSignatures
 * ============================================================ */
section('2. buildSignatures —— 最大签名集构造');

assertEq(buildSignatures(0).length, 0, 'k=0 返回空');
assertEq(buildSignatures(1).length, 0, 'k=1 返回空（最大球数 0）');

for (const k of [2, 3, 4, 5]) {
  const M = (Math.pow(3, k) - 3) / 2;
  const sigs = buildSignatures(k);

  // 数量
  assertEq(sigs.length, M, `k=${k} 签名数量为 (3^${k}-3)/2 = ${M}`);

  // 维度与取值范围
  assert(
    sigs.every(v => v.length === k && v.every(x => x === -1 || x === 0 || x === 1)),
    `k=${k} 所有签名为 k 维且分量 ∈ {-1,0,1}`
  );

  // 列平衡（每次称量左右盘球数相等）
  assert(
    colSums(sigs).every(s => s === 0),
    `k=${k} 所有列和为 0（天平平衡）`
  );

  // 无全零签名（每个球至少被称量一次）
  assert(
    sigs.every(v => v.some(x => x !== 0)),
    `k=${k} 无全零签名`
  );

  // 无重复、无互为相反数（可区分性）
  const keys = new Set(sigs.map(key));
  assertEq(keys.size, M, `k=${k} 签名无重复`);
  const conflict = sigs.some(v => keys.has(negKey(v)));
  assert(!conflict, `k=${k} 任意两签名不互为相反数`);
}

/* ============================================================
 * 3. selectBalancedSubset
 * ============================================================ */
section('3. selectBalancedSubset —— 平衡子集选择');

// N = M(k) 时应直通返回全部
{
  const k = 3, M = 12;
  const sigs = buildSignatures(k);
  const sub = selectBalancedSubset(sigs, M);
  assertEq(sub.length, M, 'N=M(k)=12 时返回全部签名');
  assert(colSums(sub).every(s => s === 0), '直通结果列平衡');
}

// 任意 N 的子集：大小正确 + 严格列平衡 + 保持可区分性
for (const N of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 20, 25, 30, 39]) {
  const k = minWeighings(N);
  const sigs = buildSignatures(k);
  const sub = selectBalancedSubset(sigs, N);

  assertEq(sub.length, N, `N=${N} 子集大小正确`);
  assertEq(sub[0].length, k, `N=${N} 子集维度为 k=${k}`);
  // 严格列平衡：物理正确性硬性要求（两盘真实球数必须相等）
  const sums = colSums(sub);
  assert(
    sums.every(s => s === 0),
    `N=${N} (k=${k}) 子集每列和严格为 0（实际 [${sums.join(',')}]）`
  );
  const keys = new Set(sub.map(key));
  assertEq(keys.size, N, `N=${N} 子集无重复签名`);
  assert(
    !sub.some(v => keys.has(negKey(v))),
    `N=${N} 子集无互为相反数的签名`
  );
}

/* ============================================================
 * 4. getWeighings
 * ============================================================ */
section('4. getWeighings —— 称量方案生成');

for (const N of [3, 12, 13]) {
  const k = minWeighings(N);
  const sigs = selectBalancedSubset(buildSignatures(k), N);
  const weighings = getWeighings(sigs);

  assertEq(weighings.length, k, `N=${N} 称量次数为 ${k}`);

  weighings.forEach((w, j) => {
    // 左右盘真实球数严格相等（物理正确性硬性要求）
    assertEq(
      w.left.length, w.right.length,
      `N=${N} 第${j + 1}次称量左右盘球数严格相等`
    );
    // 每个真实球恰好归属一处，且覆盖全部 N 个球
    const all = [...w.left, ...w.right, ...w.off].sort((a, b) => a - b);
    assertEq(all.length, N, `N=${N} 第${j + 1}次称量球数总计为 N`);
    assert(
      all.every((v, i) => v === i),
      `N=${N} 第${j + 1}次称量恰好覆盖 0..${N - 1} 且不重复`
    );
    // 分组与签名一致
    const consistent = sigs.every((v, i) =>
      (v[j] === 1 && w.left.includes(i)) ||
      (v[j] === -1 && w.right.includes(i)) ||
      (v[j] === 0 && w.off.includes(i))
    );
    assert(consistent, `N=${N} 第${j + 1}次称量分组与签名矩阵一致`);
  });
}

/* ============================================================
 * 5. solve —— 穷举全部 2N 种假球情形
 * ============================================================ */
section('5. solve —— 判假正确性（穷举验证）');

for (const N of [3, 4, 5, 8, 12, 13, 20, 30, 39, 40]) {
  const k = minWeighings(N);
  const sigs = selectBalancedSubset(buildSignatures(k), N);
  let allCorrect = true;

  for (let i = 0; i < N && allCorrect; i++) {
    for (const isHeavy of [true, false]) {
      // 模拟真实称量：假球偏重 → 结果=签名；偏轻 → 结果=签名的相反数
      const outcomes = sigs[i].map(v => (isHeavy ? v : -v));
      const r = solve(sigs, outcomes);
      if (!r || r.ball !== i || r.isHeavy !== isHeavy) allCorrect = false;
    }
  }
  assert(allCorrect, `N=${N} 全部 ${2 * N} 种假球情形判定正确`);
}

// 非法/不可能的结果序列 → null
{
  const k = 3, N = 12;
  const sigs = selectBalancedSubset(buildSignatures(k), N);
  assertEq(solve(sigs, [0, 0, 0]), null, '全平衡序列（对应全零签名）返回 null');
  assertEq(solve(sigs, [1, 1, 1]), null, '全左重序列（已被构造排除）返回 null');
}

/* ============================================================
 * 6. 端到端集成：完整求解流程
 * ============================================================ */
section('6. 端到端 —— 完整流程模拟');

for (const N of [3, 12, 13, 39, 40, 100]) {
  const k = minWeighings(N);
  const sigs = selectBalancedSubset(buildSignatures(k), N);
  const weighings = getWeighings(sigs);

  // 随机假球，模拟称量并求解
  let ok = true;
  for (let trial = 0; trial < 10; trial++) {
    const fake = Math.floor(Math.random() * N);
    const isHeavy = Math.random() < 0.5;
    const outcomes = weighings.map((_, j) =>
      sigs[fake][j] === 0 ? 0 : isHeavy ? sigs[fake][j] : -sigs[fake][j]
    );
    const r = solve(sigs, outcomes);
    if (!r || r.ball !== fake || r.isHeavy !== isHeavy) ok = false;
  }
  assert(ok, `N=${N} (k=${k}) 随机 10 组端到端流程全部正确`);
}

/* ============================================================
 * 7. 边界与健壮性
 * ============================================================ */
section('7. 边界与健壮性');

// 7.1 k=6 大签名集完整性质（k 每增加 1，规模×3，最易忽略）
{
  const k = 6, M = (Math.pow(3, 6) - 3) / 2; // 363
  const sigs = buildSignatures(k);
  assertEq(sigs.length, M, `k=6 签名数量为 (3^6-3)/2 = ${M}`);
  assert(
    sigs.every(v => v.length === 6 && v.every(x => x === -1 || x === 0 || x === 1)),
    'k=6 所有签名为 6 维且分量 ∈ {-1,0,1}'
  );
  assert(colSums(sigs).every(s => s === 0), 'k=6 所有列和为 0');
  const keys = new Set(sigs.map(key));
  assertEq(keys.size, M, 'k=6 签名无重复');
  assert(!sigs.some(v => keys.has(negKey(v))), 'k=6 无互为相反数的签名');
  assert(sigs.every(v => v.some(x => x !== 0)), 'k=6 无全零签名');
}

// 7.2 困难边界 N = M(k)-1、M(k)-2、M(k)-3（各 k 下最接近满集的非平凡子集，
//     需要使用构造最大集时被排除的"全 1 对径对"才能找到严格平衡解）
for (const N of [10, 11, 37, 38, 119, 200, 361, 362]) {
  const k = minWeighings(N);
  const sub = selectBalancedSubset(buildSignatures(k), N);
  assertEq(sub.length, N, `困难边界 N=${N} (k=${k}) 子集大小正确`);
  assert(
    colSums(sub).every(s => s === 0),
    `困难边界 N=${N} (k=${k}) 每列和严格为 0`
  );
  const keys = new Set(sub.map(key));
  assert(
    keys.size === N && !sub.some(v => keys.has(negKey(v))),
    `困难边界 N=${N} 签名可区分（无重复、无相反数）`
  );
}

// 7.3 大 N 端到端性能 sanity：完整流程应在 2 秒内完成
{
  const N = 200;
  const t0 = Date.now();
  const k = minWeighings(N);
  const sub = selectBalancedSubset(buildSignatures(k), N);
  const r = solve(sub, sub[0].map(v => v));
  const elapsed = Date.now() - t0;
  assert(r !== null && r.ball === 0 && r.isHeavy === true, 'N=200 端到端判定正确');
  assert(elapsed < 2000, `N=200 (k=${k}) 完整流程耗时 ${elapsed}ms < 2000ms`);
}

// 7.4 确定性：相同输入两次调用结果完全一致（界面回放依赖此性质）
{
  const s3 = buildSignatures(3);
  const a = JSON.stringify(selectBalancedSubset(s3, 8));
  const b = JSON.stringify(selectBalancedSubset(s3, 8));
  assertEq(a, b, 'selectBalancedSubset 相同输入结果确定');
}

// 7.5 契约外输入的优雅降级
{
  const s3 = buildSignatures(3);
  assertEq(selectBalancedSubset(s3, 0).length, 0, 'N=0 返回空数组');
  assert(
    selectBalancedSubset(s3, 20).length <= s3.length,
    'N > M(k) 时返回数量不超过 M(k)（契约外，不抛异常）'
  );
}

// 7.6 solve 对非法结果序列的健壮性
{
  const s3 = buildSignatures(3);
  const sub = selectBalancedSubset(s3, 12);
  assertEq(solve(sub, [1]), null, 'outcomes 长度不足返回 null');
  assertEq(solve(sub, [1, 0, -1, 1]), null, 'outcomes 长度超出返回 null');
  assertEq(solve(sub, [2, 0, -1]), null, 'outcomes 含非法值 2 返回 null');
  assertEq(solve(sub, [1, 0, -2]), null, 'outcomes 含非法值 -2 返回 null');
  assertEq(solve([], [1, 0]), null, '空签名矩阵返回 null');
}

section('8. analyzePrefix —— 逐步排除与轻重推断');
for (const n of [3, 4, 12, 13, 39, 40, 120]) {
  const sigs = selectBalancedSubset(buildSignatures(minWeighings(n)), n);
  const pans = getWeighings(sigs);
  // 用实际盘面独立计算偏重、偏轻的结果，逐一核对每个前缀。
  const predictions = sigs.map((_, i) => pans.map(w =>
    w.left.includes(i) ? 1 : w.right.includes(i) ? -1 : 0));
  const valid = predictions.every((row, i) => [1, -1].every(direction => {
    const results = row.map(v => direction * v);
    const totals = [];
    for (let t = 0; t <= results.length; t++) {
      const prefix = results.slice(0, t);
      const { states, counts } = analyzePrefix(sigs, prefix);
      let total = 0;
      for (let b = 0; b < n; b++) {
        const h = prefix.every((v, j) => predictions[b][j] === v);
        const l = prefix.every((v, j) => -predictions[b][j] === v);
        total += Number(h) + Number(l);
        if (states[b] !== (h && l ? 'pending' : h ? 'heavy' : l ? 'light' : 'real')) return false;
      }
      totals.push(total);
      if (counts.join() !== totals.join() || states[i] === 'real') return false;
    }
    return totals[0] === 2 * n && totals[totals.length - 1] === 1;
  }));
  assert(valid, `${n} 球全部轻重组合的逐步推理正确`);
}
assertEq(analyzePrefix(buildSignatures(3), [0, 0, 0]).counts.join(), '24,8,2,0', '矛盾时可能数归零');

/* ---------- 汇总 ---------- */
console.log(`\n${'='.repeat(50)}`);
console.log(`测试完成：通过 ${passed}，失败 ${failed}`);
if (failed > 0) {
  console.log('失败用例：');
  failures.forEach(f => console.log('  - ' + f));
  process.exit(1);
} else {
  console.log('全部通过 ✓');
}
