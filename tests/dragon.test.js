/**
 * dragon.test.js —— 「寻找奶龙」难度3 判定内核单元测试
 *
 * 测试对象：js/dragon.js
 * 运行方式（无测试框架，零依赖）：node tests/dragon.test.js
 *
 * 覆盖范围：
 *   - minWeighingsRandom：ceil(log2 N)、N=1/2 边界
 *   - createGame：参数校验、默认随机假球
 *   - weigh：称量合法性校验、三种结果语义、每轮重新随机轻重
 *   - candidates：候选集推断（倾斜取上秤、平衡取台下）、真球不被排除
 *   - nextWeighing：左右盘严格等数、不重复、只动嫌疑球/真球补位
 *   - settle：对错结算、非法输入
 *   - autoSolve：参考策略自动通关
 *   - verifyRandomMode：穷举所有假球 × 所有方向序列（核心正确性验证）
 */

'use strict';

const {
  minWeighingsRandom,
  minWeighingsByMode,
  createGame,
  weigh,
  candidates,
  settle,
  nextWeighing,
  autoSolve,
  verifyRandomMode,
} = require('../js/dragon.js');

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
// 确定性伪随机源（LCG），保证测试可重复
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const sameArray = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/* ============================================================
 * 1. minWeighingsRandom
 * ============================================================ */
section('1. minWeighingsRandom —— 理论下界 ceil(log2 N)');

for (const [N, k] of [[3, 2], [4, 2], [5, 3], [6, 3], [7, 3], [8, 3], [9, 4],
  [12, 4], [13, 4], [16, 4], [17, 5], [31, 5], [32, 5], [64, 6], [100, 7]]) {
  assertEq(minWeighingsRandom(N), k, `N=${N} 需 ${k} 次`);
}

for (const N of [3, 5, 9, 17, 33, 65]) {
  const k = minWeighingsRandom(N);
  assert(
    Math.pow(2, k - 1) < N && N <= Math.pow(2, k),
    `N=${N} 的 k=${k} 满足 2^(k-1) < N <= 2^k`
  );
}

assertEq(minWeighingsRandom(0), 0, 'N=0 返回 0');
assertEq(minWeighingsRandom(1), 0, 'N=1 返回 0');
assertEq(minWeighingsRandom(2), null, 'N=2 无解返回 null');

/* ============================================================
 * 2. createGame
 * ============================================================ */
section('2. createGame —— 开局与参数校验');

{
  const g = createGame(12, { fake: 5 });
  assertEq(g.N, 12, 'N 正确');
  assertEq(g.fake, 5, '指定假球正确');
  assertEq(g.history.length, 0, '历史为空');
}
{
  let threw = false;
  try { createGame(2); } catch (e) { threw = e instanceof RangeError; }
  assert(threw, 'N=2 抛出 RangeError');
}
{
  let threw = false;
  try { createGame(5, { fake: 5 }); } catch (e) { threw = e instanceof RangeError; }
  assert(threw, 'fake 越界抛出 RangeError');
}
{
  let allInRange = true;
  for (let i = 0; i < 50; i++) {
    const g = createGame(7);
    if (!Number.isInteger(g.fake) || g.fake < 0 || g.fake >= 7) allInRange = false;
  }
  assert(allInRange, '未指定 fake 时随机落在 [0, N)');
}

/* ============================================================
 * 3. weigh —— 合法性校验与结果语义
 * ============================================================ */
section('3. weigh —— 校验与结果语义');

const N = 4;
{
  const g = createGame(N, { fake: 0 });
  const check = (left, right, err, msg) => {
    const r = weigh(g, left, right);
    assert(r.ok === false && r.error === err, `${msg}（返回 ${JSON.stringify(r)}）`);
  };
  check(null, [], 'not-array', '非数组被拒绝');
  check([4], [0], 'range', '越界索引被拒绝');
  check([0, 1], [1], 'duplicate', '跨盘重复球被拒绝');
  check([0, 0], [1], 'duplicate', '同盘重复球被拒绝');
  check([], [], 'empty', '空称量被拒绝');
  check([0, 1], [2], 'unbalanced', '两盘球数不等被拒绝');
  assertEq(g.history.length, 0, '非法称量不写入历史');
}

{
  const mk = (fake) => createGame(N, { fake });
  assertEq(weigh(mk(0), [1], [2], () => 0).outcome, 0, '假球不在秤上 → 平衡');
  assertEq(weigh(mk(0), [0], [1], () => 0).outcome, 1, '假球在左盘且偏重 → 左重(1)');
  assertEq(weigh(mk(0), [0], [1], () => 0.9).outcome, -1, '假球在左盘且偏轻 → 右重(-1)');
  assertEq(weigh(mk(0), [1], [0], () => 0).outcome, -1, '假球在右盘且偏重 → 右重(-1)');
  assertEq(weigh(mk(0), [1], [0], () => 0.9).outcome, 1, '假球在右盘且偏轻 → 左重(1)');
}

// 每轮称量前重新随机：同一局面连续两次称量可得到不同方向
{
  const g = createGame(N, { fake: 0 });
  const seq = [0, 0.99];
  let i = 0;
  const rng = () => seq[i++];
  const r1 = weigh(g, [0], [1], rng);
  const r2 = weigh(g, [0], [1], rng);
  assertEq(r1.outcome, 1, '第 1 轮随机为偏重 → 左重');
  assertEq(r2.outcome, -1, '第 2 轮随机为偏轻 → 右重');
  assertEq(g.history.length, 2, '两次称量均入历史');
}

/* ============================================================
 * 4. candidates —— 候选集推断
 * ============================================================ */
section('4. candidates —— 候选集推断');

{
  const g = createGame(N, { fake: 0 });
  assert(sameArray(candidates(g), [0, 1, 2, 3]), '未称量时候选集为全集');
}
{
  const g = createGame(N, { fake: 0 });
  weigh(g, [0], [1], () => 0); // 倾斜
  assert(sameArray(candidates(g), [0, 1]), '倾斜 → 候选为上秤球');
}
{
  const g = createGame(N, { fake: 0 });
  weigh(g, [1], [2], () => 0); // 平衡
  assert(sameArray(candidates(g), [0, 3]), '平衡 → 候选为台下球');
}
{
  const g = createGame(N, { fake: 0 });
  weigh(g, [0], [1], () => 0);  // 倾斜 → [0,1]
  weigh(g, [2], [3], () => 0);  // 只称已知真球 → 必平衡
  assert(sameArray(candidates(g), [0, 1]), '称已知真球为无效操作，候选集不变');
}

// 真球永不被排除（随机 200 次称量压力测试）
{
  const rng = seeded(2024);
  let ok = true;
  for (let t = 0; t < 50 && ok; t++) {
    const total = 10;
    const fake = Math.floor(rng() * total);
    const g = createGame(total, { fake });
    for (let step = 0; step < 4; step++) {
      const bucket = { left: [], right: [], off: [] };
      for (let b = 0; b < total; b++) {
        const r = rng();
        bucket[r < 0.33 ? 'left' : r < 0.66 ? 'right' : 'off'].push(b);
      }
      const t2 = Math.min(bucket.left.length, bucket.right.length);
      weigh(g, bucket.left.slice(0, t2), bucket.right.slice(0, t2), rng);
      if (candidates(g).indexOf(fake) === -1) { ok = false; break; }
    }
  }
  assert(ok, '任意称量序列下真球始终留在候选集中');
}

/* ============================================================
 * 5. nextWeighing —— 参考策略的称量方案
 * ============================================================ */
section('5. nextWeighing —— 称量方案合法性');

for (const total of [3, 4, 5, 6, 7, 9, 12, 13, 31]) {
  const all = Array.from({ length: total }, (_, i) => i);
  const w = nextWeighing(all, total);
  assert(w !== null, `N=${total} 有可行方案`);
  assertEq(w.left.length, w.right.length, `N=${total} 左右盘球数相等`);
  const seen = new Set();
  let dup = false;
  for (const b of [...w.left, ...w.right, ...w.off]) {
    if (seen.has(b)) dup = true;
    seen.add(b);
  }
  assert(!dup, `N=${total} 三组互不重复`);
  assertEq(seen.size, total, `N=${total} 覆盖全部候选球`);
}

{
  const w = nextWeighing([0, 1], 4);
  assert(
    w.left.length === 1 && w.right.length === 1 &&
    w.left.concat(w.right).filter(b => b <= 1).length === 1,
    '两个嫌疑球时：一个上秤、一个留台下（另一盘用真球配平）'
  );
}

assertEq(nextWeighing([3], 5), null, '候选唯一时返回 null');

/* ============================================================
 * 6. settle —— 结算
 * ============================================================ */
section('6. settle —— 结算');

{
  const g = createGame(6, { fake: 2 });
  assert(settle(g, 2).correct === true, '猜对返回 correct=true');
  const wrong = settle(g, 5);
  assert(wrong.correct === false && wrong.fake === 2, '猜错返回真球序号');
  assertEq(settle(g, 6).error, 'range', '越界猜测返回 range');
  assertEq(settle(g, -1).error, 'range', '负数猜测返回 range');
}

/* ============================================================
 * 7. autoSolve —— 参考策略自动通关
 * ============================================================ */
section('7. autoSolve —— 自动通关');

for (const [total, fake] of [[3, 0], [4, 3], [6, 1], [12, 5], [13, 12], [31, 17]]) {
  const r = autoSolve(total, fake, seeded(total * 31 + fake));
  const k = minWeighingsRandom(total);
  assert(r.solved && r.ball === fake, `N=${total} fake=${fake} 被正确定位`);
  assert(r.steps >= 1 && r.steps <= k, `N=${total} fake=${fake} 步数 ${r.steps} ∈ [1, ${k}]`);
}

/* ============================================================
 * 8. verifyRandomMode —— 穷举所有假球 × 所有方向序列
 * ============================================================ */
section('8. verifyRandomMode —— 穷举验证');

for (let total = 3; total <= 40; total++) {
  const rep = verifyRandomMode(total);
  assert(rep.ok, `N=${total} 全部情形可解（${rep.reason || 'ok'}）`);
  assertEq(rep.maxSteps, rep.bound, `N=${total} 最坏步数恰好等于下界 ${rep.bound}`);
  assert(rep.paths > 0, `N=${total} 至少覆盖 1 条方向序列`);
}

for (const total of [63, 64, 65, 100]) {
  const rep = verifyRandomMode(total);
  assert(rep.ok, `N=${total} 全部情形可解`);
  assertEq(rep.maxSteps, rep.bound, `N=${total} 最坏步数恰好等于下界 ${rep.bound}`);
}

assertEq(verifyRandomMode(2).ok, false, 'N=2 穷举验证判定为无解');

/* ============================================================
 * 9. 确定性与性能
 * ============================================================ */
section('9. 确定性与性能');

{
  const a = autoSolve(20, 7, seeded(99));
  const b = autoSolve(20, 7, seeded(99));
  assertEq(JSON.stringify(a.history), JSON.stringify(b.history), '相同随机源产生相同历史');
}

{
  const t0 = Date.now();
  const rep = verifyRandomMode(100);
  const elapsed = Date.now() - t0;
  assert(rep.ok, 'N=100 穷举验证通过');
  assert(elapsed < 3000, `N=100 穷举验证耗时 ${elapsed}ms < 3000ms`);
}

/* ============================================================
 * 10. 三种难度：known / fixed / random
 * ============================================================ */
section('10. 三种难度 —— known / fixed / random');

// known：轻重固定且开局即告知，每轮随机源不应影响结果
{
  const g = createGame(3, { mode: 'known', fake: 0, heavy: true });
  assertEq(g.mode, 'known', 'mode 记录为 known');
  assertEq(g.heavy, true, 'known 难度保存真实轻重');
  assertEq(weigh(g, [0], [1], () => 0.99).outcome, 1, 'known 难度不受每轮随机源影响（固定偏重 → 左重）');
  assertEq(weigh(g, [0], [1], () => 0).outcome, 1, 'known 难度多次称量结果一致');
  assert(sameArray(candidates(g), [0]), 'known 难度可直接锁定偏重的左盘球');
}

// fixed：轻重固定但未知 → 候选需保留"左盘偏重"与"右盘偏轻"两种解释
{
  const g = createGame(4, { mode: 'fixed', fake: 1, heavy: false });
  assertEq(g.heavy, false, 'fixed 难度保存真实轻重（对玩家不可见）');
  assertEq(weigh(g, [2], [1], () => 0.1).outcome, 1, 'fixed 难度：假球偏轻且在右盘 → 左重');
  assert(sameArray(candidates(g), [1, 2]), 'fixed 难度候选保留两种轻重解释');
}

// fixed：同一局内结果不受随机源影响
{
  const g = createGame(5, { mode: 'fixed', fake: 3, heavy: true });
  const a = weigh(g, [3], [4], () => 0).outcome;
  const b = weigh(g, [3], [4], () => 0.99).outcome;
  assertEq(a, b, 'fixed 难度两次称量结果相同');
}

// random：每轮重抽（回归）
{
  const g = createGame(5, { mode: 'random', fake: 0 });
  assertEq(g.heavy, null, 'random 难度不保存轻重');
  const seq = [0, 0.99];
  let i = 0;
  const r1 = weigh(g, [0], [1], () => seq[i++]).outcome;
  const r2 = weigh(g, [0], [1], () => seq[i++]).outcome;
  assert(r1 !== r2, 'random 难度同一称量两次可得到不同方向');
}

// 默认难度仍是 random（向后兼容）
assertEq(createGame(6, { fake: 2 }).mode, 'random', '未指定 mode 时默认 random');

// 结算揭晓轻重
assertEq(settle(createGame(5, { mode: 'known', fake: 2, heavy: true }), 2).heavy, true, 'known 结算揭晓轻重');
assertEq(settle(createGame(5, { mode: 'fixed', fake: 2, heavy: false }), 2).heavy, false, 'fixed 结算揭晓轻重');
assertEq(settle(createGame(5, { mode: 'random', fake: 2 }), 2).heavy, null, 'random 结算不揭晓轻重');

// 非法 mode
{
  let threw = false;
  try { createGame(5, { mode: 'xxx' }); } catch (e) { threw = e instanceof RangeError; }
  assert(threw, '非法 mode 抛出 RangeError');
}

// known 难度：任意称量序列下真球始终留在候选集中
{
  const rng = seeded(7);
  let ok = true;
  for (let t = 0; t < 30 && ok; t++) {
    const total = 9;
    const fake = Math.floor(rng() * total);
    const g = createGame(total, { mode: 'known', fake, heavy: true, rng });
    for (let s = 0; s < 3; s++) {
      const left = [], right = [];
      for (let b = 0; b < total; b++) {
        const r = rng();
        if (r < 0.3) left.push(b); else if (r < 0.6) right.push(b);
      }
      const t2 = Math.min(left.length, right.length);
      if (t2 === 0) continue;
      weigh(g, left.slice(0, t2), right.slice(0, t2), rng);
      if (candidates(g).indexOf(fake) === -1) { ok = false; break; }
    }
  }
  assert(ok, 'known 难度任意称量序列下真球始终留在候选集中');
}

section('minWeighingsByMode —— 三难度理论下界');
assertEq(minWeighingsByMode('known', 12), 3, '已知轻重 12 球需 3 次');
assertEq(minWeighingsByMode('known', 3), 1, '已知轻重 3 球需 1 次');
assertEq(minWeighingsByMode('known', 9), 2, '已知轻重 9 球需 2 次（注意浮点取整陷阱）');
assertEq(minWeighingsByMode('fixed', 12), 3, '固定轻重 12 球需 3 次');
for (const [n, k] of [[3, 2], [4, 2], [5, 3], [13, 3], [14, 4], [40, 4]]) {
  assertEq(minWeighingsByMode('fixed', n), k, `固定轻重 ${n} 球只定位球号需 ${k} 次`);
}
assertEq(minWeighingsByMode('random', 12), 4, '每轮随机 12 球需 4 次');
assertEq(minWeighingsByMode('random', 8), 3, '每轮随机 8 球需 3 次');
assertEq(minWeighingsByMode('random', 2), null, '每轮随机 2 球无解');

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
