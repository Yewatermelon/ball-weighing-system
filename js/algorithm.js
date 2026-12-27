/**
 * algorithm.js —— 多球称量问题核心算法
 * 负责人：开发A（算法工程师）
 *
 * 本模块为纯逻辑模块，不依赖 DOM，可独立测试。
 * 采用"三进制签名法"（非自适应策略）：
 *   1. 计算最少称量次数 k = ceil(log3(2N+3))
 *   2. 构造签名矩阵（每个球一个 k 维向量，分量 ∈ {-1,0,1}）
 *      - +1: 放左盘， -1: 放右盘， 0: 不上秤
 *      - 约束：每列 +1 与 -1 数量相等（天平平衡）；任意两球签名不互为相反数
 *   3. 生成 k 次称量的左右盘分组
 *   4. 根据称量结果序列匹配签名（或其相反数）定位假球并判定轻重
 */

/* ============================================================
 *  对外 API（与 docs/api-contract.md 严格一致，不得随意修改签名）
 * ============================================================ */

/**
 * 计算 N 球问题所需的最少称量次数
 * @param {number} N - 球的总数（N >= 3）
 * @returns {number} k - 最少称量次数
 */
function minWeighings(N) {
  if (N < 3) return 0;
  let k = 1;
  while ((Math.pow(3, k) - 3) / 2 < N) k++;
  return k;
}

/**
 * 构造最大签名集：共 M(k) = (3^k - 3) / 2 个签名
 * @param {number} k - 称量次数
 * @returns {number[][]} M(k) × k 的矩阵，元素 ∈ {-1, 0, 1}
 */
function buildSignatures(k) {
  if (k < 2) return [];
  // 1. 生成所有"首个非零分量为 +1"的非零向量（每个对径对取一个代表）
  const P = [];
  const stack = [[]];
  while (stack.length) {
    const cur = stack.pop();
    if (cur.length === k) {
      let first = -1;
      for (let j = 0; j < k; j++) if (cur[j] !== 0) { first = j; break; }
      if (first !== -1 && cur[first] === 1) P.push(cur.slice());
      continue;
    }
    for (const d of [-1, 0, 1]) { cur.push(d); stack.push(cur.slice()); cur.pop(); }
  }
  // 2. 移除全 +1 向量 (1,1,...,1)，使 T-v 各分量为偶数
  const allOnes = new Array(k).fill(1);
  const idx = P.findIndex(v => v.every((x, i) => x === allOnes[i]));
  if (idx !== -1) P.splice(idx, 1);
  // 3. 构造翻转子集 F（递归构造，无需搜索）
  const F = constructF(k);
  const FSet = new Set(F.map(v => v.join(',')));
  // 4. 对 F 中的向量取反，使各列和为 0
  return P.map(v => FSet.has(v.join(',')) ? v.map(x => -x) : v);
}

/**
 * 从最大签名集中选出 N 个签名，使每列 +1 与 -1 数量严格相等
 * @param {number[][]} signatures - buildSignatures 的输出（列平衡的最大签名集）
 * @param {number} N - 需要的球数（N <= signatures.length）
 * @returns {number[][]} N × k 的签名矩阵（每列和严格为 0）
 *
 * 原理：任何合法签名集每对 {v,-v} 至多取一个，故解空间是"对径对 + 符号"
 * 的选择。搜索 universe 取完整的 (3^k-1)/2 个对径对——即由 signatures 规范化
 * 得到的 M(k) 对，再补回构造最大集时排除的"全 1 对"。这对 M(k)-1 等
 * 近满情形是必需的（可证明：仅用 M(k) 对时 M-1 元严格平衡解不存在）。
 *
 * 严格平衡是物理正确性的硬性要求：若某次称量两盘真实球数不等，
 * 天平倾斜方向将由球数差主导，观察结果不再等于 ±签名，判假失效。
 */
function selectBalancedSubset(signatures, N) {
  const M = signatures.length;
  if (N >= M) return signatures.slice(0, M); // 全集本身列平衡，直通
  if (N <= 0) return [];
  const k = signatures[0].length;

  // 重构完整对径对 universe：规范化到"首个非零分量为 +1"的代表形式
  const toRep = v => {
    let first = v.findIndex(x => x !== 0);
    return v[first] === 1 ? v.slice() : v.map(x => -x);
  };
  const universe = [];
  const seen = new Set();
  for (const v of signatures) {
    const r = toRep(v);
    const key = r.join(',');
    if (!seen.has(key)) { seen.add(key); universe.push(r); }
  }
  const allOnes = new Array(k).fill(1).join(',');
  if (!seen.has(allOnes)) universe.push(new Array(k).fill(1));

  // 确定性伪随机（重启打乱用，保证测试可重复）
  let seed = 0x9e3779b9;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }

  function search(order) {
    const colSum = new Array(k).fill(0);
    const chosen = [];
    const BUDGET = 500000;
    let nodes = 0;
    let aborted = false;
    // 回溯期间不用异常控制流程（预算耗尽用标志位上抛），
    // 循环内不做数组回调与迭代器分配，避免引擎优化路径上的偶发错误
    function bt(pos) {
      if (aborted) return false;
      if (chosen.length === N) return isZero(colSum);
      const rem = order.length - pos;
      if (rem < N - chosen.length) return false;
      if (++nodes > BUDGET) { aborted = true; return false; }
      for (let j = 0; j < k; j++) if (Math.abs(colSum[j]) > rem) return false;
      const v = universe[order[pos]];
      // 两个符号按"使 |colSum| 增量小者优先"尝试，最后考虑跳过
      let first = 1, best = Infinity;
      for (let ei = 0; ei < 2; ei++) {
        const e = ei === 0 ? 1 : -1;
        let cost = 0;
        for (let j = 0; j < k; j++) cost += Math.abs(colSum[j] + e * v[j]);
        if (cost < best) { best = cost; first = e; }
      }
      for (let ei = 0; ei < 2; ei++) {
        const e = ei === 0 ? first : -first;
        for (let j = 0; j < k; j++) colSum[j] += e * v[j];
        chosen.push(e === 1 ? v : negate(v));
        const found = bt(pos + 1);
        if (found) return true;
        chosen.pop();
        for (let j = 0; j < k; j++) colSum[j] -= e * v[j];
        if (aborted) return false;
      }
      return bt(pos + 1); // 跳过该对
    }
    return bt(0) ? chosen.slice() : null;
  }

  // 首次按自然顺序搜索；失败则打乱顺序重启（确定性洗牌，不用随机比较器排序）
  let order = universe.map((_, i) => i);
  for (let attempt = 0; attempt < 20; attempt++) {
    const r = search(order);
    if (r) return r;
    order = shuffled(order, rnd);
  }
  // 搜索失败必须显式报错：截断签名集不保证列平衡，会产出物理上错误的称量方案
  throw new Error(`无法为 N=${N} 找到严格列平衡的签名子集`);
}

/**
 * 根据签名矩阵生成称量方案
 * @param {number[][]} sigs - N × k 签名矩阵
 * @returns {Array<{left:number[], right:number[], off:number[]}>} 长度为 k 的数组
 */
function getWeighings(sigs) {
  const N = sigs.length;
  const k = sigs[0].length;
  const weighings = [];
  for (let j = 0; j < k; j++) {
    const left = [], right = [], off = [];
    for (let i = 0; i < N; i++) {
      if (sigs[i][j] === 1) left.push(i);
      else if (sigs[i][j] === -1) right.push(i);
      else off.push(i);
    }
    weighings.push({ left, right, off });
  }
  return weighings;
}

/**
 * 根据称量结果判定假球
 * @param {number[][]} sigs - N × k 签名矩阵
 * @param {number[]} outcomes - k 次结果，元素 ∈ {-1, 0, 1}（1=左重, 0=平衡, -1=右重）
 * @returns {{ball:number, isHeavy:boolean} | null} 假球索引（0-based）及是否偏重
 */
function solve(sigs, outcomes) {
  const N = sigs.length;
  // 输入防御：签名矩阵为空，或结果序列长度/取值与契约不符时无法判定
  if (N === 0) return null;
  const k = sigs[0].length;
  if (!Array.isArray(outcomes) || outcomes.length !== k) return null;
  if (outcomes.some(o => o !== -1 && o !== 0 && o !== 1)) return null;
  for (let i = 0; i < N; i++) {
    // 若球 i 偏重，结果序列应等于其签名
    if (sigs[i].every((v, j) => v === outcomes[j])) return { ball: i, isHeavy: true };
    // 若球 i 偏轻，结果序列应等于其签名的相反数
    if (sigs[i].every((v, j) => -v === outcomes[j])) return { ball: i, isHeavy: false };
  }
  return null;
}

/* ============================================================
 *  内部辅助函数（不属于对外 API，开发A可自由修改）
 * ============================================================ */

/** 生成 {-1,0,1}^dim 的所有向量 */
function genAll(dim) {
  if (dim === 0) return [[]];
  const res = [];
  for (const d of [-1, 0, 1])
    for (const rest of genAll(dim - 1)) res.push([d, ...rest]);
  return res;
}

/**
 * 递归构造翻转子集 F_k（使翻转后各列和为 0）
 * F_2 = {(1,0)}
 * F_k = A_k ∪ B_k，其中：
 *   A_k = {(1,0,t) : t ∈ {-1,0,1}^(k-2)}   共 3^(k-2) 个
 *   B_k = {(1,1,t) : t ∈ T_{k-1}}
 *   T_m = {(0,t): t∈{-1,0,1}^(m-2)} ∪ {(1,t): t∈T_{m-1}},  T_2={(0)}
 */
function constructF(k) {
  if (k === 2) return [[1, 0]];
  const res = [];
  for (const t of genAll(k - 2)) res.push([1, 0, ...t]);
  for (const t of constructT(k - 1)) res.push([1, 1, ...t]);
  return res;
}

function constructT(m) {
  if (m === 2) return [[0]];
  const res = [];
  for (const t of genAll(m - 2)) res.push([0, ...t]);
  for (const t of constructT(m - 1)) res.push([1, ...t]);
  return res;
}

/** 判断数值向量是否全为 0 */
function isZero(arr) {
  for (let i = 0; i < arr.length; i++) if (arr[i] !== 0) return false;
  return true;
}

/** 返回向量的相反数（新数组） */
function negate(v) {
  const out = new Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = -v[i];
  return out;
}

/** Fisher–Yates 洗牌：返回新数组，使用传入的确定性随机源 */
function shuffled(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/**
 * 对已知结果前缀逐列排除假设。每个球有偏重、偏轻两个独立假设。
 * counts[0] 为初始可能数，此后每项是完成一次称量后的剩余可能数。
 */
function analyzePrefix(sigs, observed) {
  const counts = new Array(observed.length + 1).fill(0);
  counts[0] = 2 * sigs.length;
  const states = sigs.map(sig => {
    let heavy = true, light = true;
    for (let j = 0; j < observed.length; j++) {
      heavy = heavy && sig[j] === observed[j];
      light = light && -sig[j] === observed[j];
      counts[j + 1] += Number(heavy) + Number(light);
    }
    if (heavy && light) return 'pending';
    if (heavy) return 'heavy';
    if (light) return 'light';
    return 'real';
  });
  return { states, counts };
}

// 暴露到全局（浏览器环境），供 ui.js / main.js 调用
if (typeof window !== 'undefined') {
  window.BallAlgorithm = { minWeighings, buildSignatures, selectBalancedSubset, getWeighings, solve, analyzePrefix };
}
// Node 环境导出（供单元测试使用，不影响浏览器契约）
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { minWeighings, buildSignatures, selectBalancedSubset, getWeighings, solve, analyzePrefix };
}
