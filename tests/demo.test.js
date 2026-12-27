/**
 * demo.test.js —— 最少称量方案演示构造器测试
 *
 * 覆盖：known / fixed / random 三档难度
 *   - 步数等于理论下界
 *   - 每步左右盘球数相等
 *   - 方案结果只与隐藏球自洽（不会指向第二只球）
 *
 * 运行：node tests/demo.test.js
 */

const Demo = require('../js/demo.js');
const Dragon = require('../js/dragon.js');

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) pass++;
  else { fail++; console.error(`  ✗ ${msg}`); }
}
function assertEq(actual, expected, msg) {
  if (actual === expected) pass++;
  else {
    fail++;
    console.error(`  ✗ ${msg}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`);
  }
}
function section(title) { console.log(`\n--- ${title} ---`); }

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function sameArray(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
function signatureOf(steps, ball) {
  return steps.map((s) => {
    if (s.left.indexOf(ball) !== -1) return 1;
    if (s.right.indexOf(ball) !== -1) return -1;
    return 0;
  });
}

function checkSignatureMode(mode, N, fake, heavy) {
  const plan = Demo.buildPlan(N, mode, fake, heavy);
  assertEq(plan.steps.length, Dragon.minWeighingsByMode(mode, N), `${mode} ${N} 球步数达下界`);
  assert(plan.steps.every((s) => s.left.length === s.right.length), `${mode} 每步左右盘等数`);

  const outcomes = plan.steps.map((s) => s.outcome);
  let matches = 0;
  for (let b = 0; b < N; b++) {
    const sig = signatureOf(plan.steps, b);
    const expected = heavy ? sig : sig.map((x) => -x);
    if (sameArray(expected, outcomes) ||
        (mode === 'fixed' && sameArray(expected.map(x => -x), outcomes))) {
      matches++;
      assertEq(b, fake, `${mode} 结果只指向隐藏球`);
    }
  }
  assertEq(matches, 1, `${mode} 只有唯一球与结果自洽`);
}

section('1. 已知轻重');
[3, 4, 9, 12, 13, 40].forEach((N) => {
  checkSignatureMode('known', N, Math.floor(N / 2), true);
  checkSignatureMode('known', N, (N + 1) % N, false);
});

section('2. 未知轻重固定');
[3, 12, 13, 39, 40].forEach((N) => {
  checkSignatureMode('fixed', N, Math.floor(N / 2), true);
  checkSignatureMode('fixed', N, (N + 1) % N, false);
});

// 所有允许的球数，逐球尝试偏重和偏轻。候选推理只使用盘面和结果。
for (let n = 3; n <= 40; n++) {
  const expected = n <= 4 ? 2 : n <= 13 ? 3 : 4;
  const reference = Demo.buildPlan(n, 'fixed', 0, true);
  const correct = Array.from({ length: n }, (_, i) => i).every(fake =>
    [true, false].every(heavy => {
      const plan = Demo.buildPlan(n, 'fixed', fake, heavy);
      const game = Dragon.createGame(n, { mode: 'fixed', fake, heavy });
      if (plan.bound !== expected || plan.steps.length !== expected) return false;
      for (const [j, step] of plan.steps.entries()) {
        const { left, right, outcome } = step;
        if (!sameArray(left, reference.steps[j].left) || !sameArray(right, reference.steps[j].right)) return false;
        const actual = Dragon.weigh(game, left, right);
        if (!actual.ok || actual.outcome !== outcome) return false;
      }
      return sameArray(Dragon.candidates(game), [fake]);
    })
  );
  assert(correct, `fixed ${n} 球：分组独立于答案，所有球号与轻重均唯一定位`);
}

section('3. 每轮随机轻重');
[3, 8, 12, 20].forEach((N) => {
  const fake = Math.floor(N / 2);
  const plan = Demo.buildPlan(N, 'random', fake, false, seeded(N + 17));
  // autoSolve 一旦唯一确定就提前结束，因此实际步数可能少于理论上限 ceil(log2 N)
  const bound = Dragon.minWeighingsByMode('random', N);
  assert(plan.steps.length > 0 && plan.steps.length <= bound, `random ${N} 球步数不超过理论上限 ${bound}`);
  assert(plan.steps.every((s) => s.left.length === s.right.length), `random ${N} 每步左右盘等数`);
  let matches = 0;
  for (let b = 0; b < N; b++) {
    let ok = true;
    for (const s of plan.steps) {
      const onScale = s.left.indexOf(b) !== -1 || s.right.indexOf(b) !== -1;
      if (onScale !== (s.outcome !== 0)) { ok = false; break; }
    }
    if (ok) {
      matches++;
      assertEq(b, fake, `random ${N} 结果只指向隐藏球`);
    }
  }
  assertEq(matches, 1, `random ${N} 只有唯一球与结果自洽`);
});

section('4. 非法输入');
let threw = false;
try { Demo.buildPlan(12, 'fixed', 3, undefined); } catch (e) { threw = e instanceof TypeError; }
assert(threw, '缺少 heavy 抛出 TypeError');

console.log(`\n==================================================`);
console.log(`测试完成：通过 ${pass}，失败 ${fail}`);
if (fail === 0) console.log('全部通过 ✓');
console.log('==================================================');
process.exitCode = fail === 0 ? 0 : 1;
