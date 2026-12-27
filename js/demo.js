/**
 * demo.js —— 「最少称量方案演示」方案构造器
 *
 * 依赖：js/dragon.js（random 难度参考策略）、js/algorithm.js（经典签名法）
 * 输出统一的 steps：[{ left:number[], right:number[], outcome:-1|0|1 }]
 * 只负责算方案，不碰 DOM；浏览器挂 window.BallDemo，Node 下可 require 做单测。
 *
 * 三档难度分别用各自的最优策略：
 *   known  已知轻重：3^k >= N，签名取 ± 对 + 全零向量，天然列平衡
 *   fixed  未知轻重固定：只定位球号，(3^k-1)/2 >= N
 *   random 每轮重抽：复用 dragon.js 的 autoSolve，ceil(log2 N) 步
 */

const BallDemo = (function () {
  'use strict';

  const Dragon = (typeof window !== 'undefined' && window.DragonGame)
    ? window.DragonGame
    : require('./dragon.js');
  const Algo = (typeof window !== 'undefined' && window.BallAlgorithm)
    ? window.BallAlgorithm
    : require('./algorithm.js');

  /** 校验输入并构造演示方案 */
  function buildPlan(N, mode, fake, heavy, rng) {
    if (!Number.isInteger(N) || N < 3) throw new RangeError('N 必须为 >= 3 的整数');
    if (!Number.isInteger(fake) || fake < 0 || fake >= N) throw new RangeError('fake 越界');
    if (mode !== 'known' && mode !== 'fixed' && mode !== 'random') {
      throw new RangeError('mode 必须是 known / fixed / random');
    }
    if (mode === 'random') return buildRandomPlan(N, fake, rng);
    if (typeof heavy !== 'boolean') throw new TypeError('known/fixed 需要明确的 heavy 布尔值');
    return buildSignaturePlan(N, mode, fake, heavy);
  }

  /** random：直接复用已穷举验证过的 autoSolve 策略 */
  function buildRandomPlan(N, fake, rng) {
    const res = Dragon.autoSolve(N, fake, rng);
    if (!res.solved) throw new Error('random 难度未能构造出方案（N=2 无解）');
    return {
      mode: 'random',
      bound: res.bound,
      steps: res.history.map((h) => ({
        left: h.left.slice(),
        right: h.right.slice(),
        outcome: h.outcome,
      })),
    };
  }

  function buildFixedSignatures(N, k) {
    const full = Algo.buildSignatures(k);
    // 仅定位球号时，全程平衡可唯一指向从未上秤的最后一球。
    // 方案与隐藏球无关，普通求解仍使用非零签名判定轻重。
    if (N === full.length + 1) return [...full, new Array(k).fill(0)];
    return Algo.selectBalancedSubset(full, N);
  }

  /** known / fixed：用签名矩阵生成方案，再按隐藏奶龙算出每步结果 */
  function buildSignaturePlan(N, mode, fake, heavy) {
    const k = Dragon.minWeighingsByMode(mode, N);
    const sigs = mode === 'known'
      ? buildKnownSignatures(N, k)
      : buildFixedSignatures(N, k);
    if (!sigs || sigs.length !== N) throw new Error('签名集构造失败');

    const weighings = Algo.getWeighings(sigs);
    const fakeSig = sigs[fake];
    const steps = weighings.map((w, j) => {
      const v = fakeSig[j];
      return {
        left: w.left.slice(),
        right: w.right.slice(),
        outcome: heavy ? v : -v,
      };
    });
    return { mode, bound: k, steps };
  }

  /**
   * 已知轻重时的最小签名集：取 (3^k-1)/2 对 ± 向量中的若干对，
   * N 为奇数时再补一个全零签名。每列天然和为 0（两盘球数相等）。
   */
  function buildKnownSignatures(N, k) {
    const reps = [];
    const total = Math.pow(3, k);
    for (let code = 0; code < total; code++) {
      let x = code;
      const v = [];
      for (let j = 0; j < k; j++) {
        v.push(x % 3 - 1);
        x = Math.floor(x / 3);
      }
      const first = v.findIndex((d) => d !== 0);
      // 只保留「首个非零分量为 +1」的非零向量；全零向量最后按需单独补入
      if (first !== -1 && v[first] === 1) reps.push(v);
    }

    const sigs = [];
    const pairs = Math.floor(N / 2);
    if (pairs > reps.length) throw new Error('known 签名对数量不足');
    for (let i = 0; i < pairs; i++) {
      const v = reps[i];
      sigs.push(v, v.map((d) => -d));
    }
    if (N % 2 === 1) sigs.push(new Array(k).fill(0));
    return sigs;
  }

  return { buildPlan, buildKnownSignatures };
})();

if (typeof window !== 'undefined') window.BallDemo = BallDemo;
if (typeof module !== 'undefined' && module.exports) module.exports = BallDemo;
