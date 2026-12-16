/**
 * dragon.js —— 「寻找奶龙」难度3（轻重未知且每轮随机重抽）判定内核
 *
 * 纯逻辑模块：不依赖 DOM。浏览器挂载到 window.DragonGame，Node 下 module.exports。
 * 测试命令：node tests/dragon.test.js
 *
 * 【理论依据】
 * 【三种难度】
 *   known  已知轻重：一局内轻重固定，且开局即告知玩家
 *   fixed  未知轻重：一局内轻重固定，但不告知（经典十二球问题）
 *   random 未知轻重且每轮重抽：难度3
 *
 * 难度3 中，假球在每次称量前被重新随机指定为重或轻，因此：
 *   - 假球不在秤上 → 必然平衡（两盘真球数量相等）；
 *   - 假球在秤上 → 必然倾斜，但"左重/右重"各 1/2，与是哪个球、放在哪一侧无关。
 * 即"倾斜方向"是纯噪声，唯一有效信息是"是否平衡"：
 *     平衡 ⟺ 假球不在本轮秤上
 * 每次称量恰好 1 bit，于是最少次数 k = ceil(log2 N)，且可达成：
 * 每轮把候选集对半切——一半上秤、一半留下，倾斜则取上秤那半，平衡则取留下那半。
 * 代价：永远判不出轻重。另：N = 2 无解（两球只能同时上秤，任何称量都倾斜，零信息）。
 */

/* ============================================================
 *  对外 API
 * ============================================================ */

/** 难度标识 */
const MODES = { KNOWN: 'known', FIXED: 'fixed', RANDOM: 'random' };

/**
 * 难度3 的最少称量次数（理论下界 ceil(log2 N)，且由 nextWeighing 的策略可达）
 * @param {number} N - 球的总数
 * @returns {number|null} N<=1 → 0（无需称量）；N=2 → null（无解）；否则 ceil(log2 N)
 */
function minWeighingsRandom(N) {
  if (!Number.isInteger(N) || N <= 1) return 0;
  if (N === 2) return null;
  return Math.ceil(Math.log2(N));
}

/**
 * 按难度返回理论最少称量次数（供界面“显示理论最少步数”按钮使用）
 *   known  已知轻重：每次 3 种结果，需区分 N 只球 → 3^k >= N
 *   fixed  未知轻重固定：需区分 2N 种状态，且每轮两盘球数相等 → (3^k-3)/2 >= N
 *   random 每轮重抽：方向是噪声，只有“平衡/倾斜”1 bit → 2^k >= N
 * @param {'known'|'fixed'|'random'} mode
 * @param {number} N
 * @returns {number|null} 最少次数；random 且 N=2 时无解返回 null
 */
function minWeighingsByMode(mode, N) {
  if (!Number.isInteger(N) || N < 1) return 0;
  if (mode === MODES.RANDOM) return minWeighingsRandom(N);
  if (mode === MODES.KNOWN) {
    let k = 0;
    while (Math.pow(3, k) < N) k++;
    return k;
  }
  if (mode === MODES.FIXED) {
    if (N < 3) return null;
    let k = 1;
    while ((Math.pow(3, k) - 3) / 2 < N) k++;
    return k;
  }
  throw new RangeError('mode 必须是 known / fixed / random');
}

/**
 * 创建一局游戏（含隐藏假球）
 * @param {number} N - 球的总数（N >= 3）
 * @param {{mode?:'known'|'fixed'|'random', fake?:number, heavy?:boolean, rng?:function():number}} [opts]
 *        mode 默认 'random'；heavy 仅对 known/fixed 生效（未指定则随机），
 *        random 难度下轻重每轮重抽，故不保存
 * @returns {{N:number, mode:string, fake:number, heavy:boolean|null, history:Array}} 游戏状态
 */
function createGame(N, opts) {
  if (!Number.isInteger(N) || N < 3) {
    throw new RangeError('N 必须为 >= 3 的整数（N=2 无法判定）');
  }
  const o = opts || {};
  const mode = o.mode === undefined ? MODES.RANDOM : o.mode;
  if (mode !== MODES.KNOWN && mode !== MODES.FIXED && mode !== MODES.RANDOM) {
    throw new RangeError('mode 必须是 known / fixed / random');
  }
  const rand = typeof o.rng === 'function' ? o.rng : Math.random;
  const fake = o.fake === undefined ? Math.floor(rand() * N) : o.fake;
  if (!Number.isInteger(fake) || fake < 0 || fake >= N) {
    throw new RangeError('fake 必须为 [0, N) 内的整数');
  }
  const heavy = mode === MODES.RANDOM
    ? null
    : (o.heavy === undefined ? rand() < 0.5 : !!o.heavy);
  return { N, mode, fake, heavy, history: [] };
}

/**
 * 执行一次称量（会向 game.history 追加记录）
 * @param {object} game - createGame 的返回值
 * @param {number[]} left - 左盘球索引（0-based）
 * @param {number[]} right - 右盘球索引
 * @param {function():number} [rng] - 随机源，返回 [0,1)；<0.5 视为本轮偏重
 * @returns {{ok:true, outcome:-1|0|1, heavy:boolean} | {ok:false, error:string}}
 *          outcome：1=左重，0=平衡，-1=右重（与 docs/api-contract.md 一致）
 */
function weigh(game, left, right, rng) {
  const error = validateWeighing(game.N, left, right);
  if (error) return { ok: false, error };

  const rand = typeof rng === 'function' ? rng : Math.random;
  // random 难度每轮重抽；known / fixed 一局内固定
  const heavy = game.mode === MODES.RANDOM ? rand() < 0.5 : game.heavy;
  const onLeft = left.indexOf(game.fake) !== -1;
  const onRight = right.indexOf(game.fake) !== -1;

  let outcome = 0;
  if (onLeft) outcome = heavy ? 1 : -1;
  else if (onRight) outcome = heavy ? -1 : 1;

  game.history.push({ left: left.slice(), right: right.slice(), outcome, heavy });
  return { ok: true, outcome, heavy };
}

/**
 * 当前仍可能为假球的候选集
 *   random：只依赖"是否平衡"（倾斜方向是噪声）
 *   known / fixed：要求存在一种（known 下是已知的那一种）轻重，使全部结果自洽
 * @param {object} game
 * @returns {number[]} 升序候选球索引
 */
function candidates(game) {
  const res = [];
  for (let b = 0; b < game.N; b++) {
    let ok;
    if (game.mode === MODES.RANDOM) {
      ok = true;
      for (const h of game.history) {
        const onScale = h.left.indexOf(b) !== -1 || h.right.indexOf(b) !== -1;
        if (onScale !== (h.outcome !== 0)) { ok = false; break; }
      }
    } else {
      const dirs = game.mode === MODES.KNOWN ? [game.heavy] : [true, false];
      ok = false;
      for (const heavy of dirs) {
        let consistent = true;
        for (const h of game.history) {
          if (predictOutcome(h, b, heavy) !== h.outcome) { consistent = false; break; }
        }
        if (consistent) { ok = true; break; }
      }
    }
    if (ok) res.push(b);
  }
  return res;
}

/**
 * 结算：任何时候都可以报出假球序号
 * @param {object} game
 * @param {number} guess - 玩家猜测的球索引（0-based）
 * @returns {{correct:boolean, fake:number, heavy:boolean|null} | {error:string}}
 *          heavy：known/fixed 揭晓真实轻重；random 下轻重每轮重抽，返回 null
 */
function settle(game, guess) {
  if (!Number.isInteger(guess) || guess < 0 || guess >= game.N) return { error: 'range' };
  return {
    correct: guess === game.fake,
    fake: game.fake,
    heavy: game.mode === MODES.RANDOM ? null : game.heavy,
  };
}

/**
 * 参考最优策略的下一步称量：把候选集尽量对半切
 *   上秤 s 个嫌疑球（s 为偶数时直接对半分；s 为奇数时补一个已知真球配平），
 *   其余 c-s 个嫌疑球留在台下。
 * @param {number[]} C - 候选集
 * @param {number} N - 球总数（用于找出已知真球）
 * @returns {{left:number[], right:number[], off:number[]} | null} 已唯一确定时返回 null
 */
function nextWeighing(C, N) {
  const c = C.length;
  if (c <= 1) return null;
  const realCount = N - c;
  let best = null;
  for (let s = 1; s < c; s++) {
    if (s % 2 === 1 && realCount === 0) continue; // 奇数个嫌疑球需一个真球配平
    const worst = Math.max(s, c - s);
    if (!best || worst < best.worst || (worst === best.worst && s < best.s)) {
      best = { s, worst };
    }
  }
  if (!best) return null;

  const s = best.s;
  const onScale = C.slice(0, s);
  const half = Math.floor(s / 2);
  const left = onScale.slice(0, half);
  const right = onScale.slice(half);
  if (right.length !== left.length) {
    const inC = new Set(C);
    for (let b = 0; b < N; b++) {
      if (!inC.has(b)) { left.push(b); break; } // 补真球到左盘
    }
  }
  left.sort((a, b) => a - b);
  right.sort((a, b) => a - b);
  return { left, right, off: C.slice(s) };
}

/**
 * 用参考最优策略自动打完一局
 * @param {number} N
 * @param {number} fake - 隐藏假球（0-based）
 * @param {function():number} [rng]
 * @returns {{solved:boolean, steps:number, ball:number|null, bound:number|null, history:Array}}
 */
function autoSolve(N, fake, rng) {
  const game = createGame(N, { fake });
  const rand = typeof rng === 'function' ? rng : Math.random;
  const bound = minWeighingsRandom(N);
  for (;;) {
    const C = candidates(game);
    if (C.length === 1) {
      return { solved: true, steps: game.history.length, ball: C[0], bound, history: game.history };
    }
    if (bound === null || game.history.length >= bound) {
      return { solved: false, steps: game.history.length, ball: null, bound, history: game.history };
    }
    const w = nextWeighing(C, N);
    if (!w) {
      return { solved: false, steps: game.history.length, ball: null, bound, history: game.history };
    }
    weigh(game, w.left, w.right, rand);
  }
}

/**
 * 穷举验证：对每个假球，遍历所有"轻重方向序列"，确认都能在 bound 步内唯一识别
 * @param {number} N
 * @returns {{ok:boolean, N:number, bound:number|null, maxSteps:number, paths:number, reason:string|null}}
 */
function verifyRandomMode(N) {
  const bound = minWeighingsRandom(N);
  const report = { ok: true, N, bound, maxSteps: 0, paths: 0, reason: null };
  if (bound === null) {
    report.ok = false;
    report.reason = 'unsolvable';
    return report;
  }

  for (let fake = 0; fake < N && report.ok; fake++) {
    const stack = [createGame(N, { fake })];
    while (stack.length && report.ok) {
      const game = stack.pop();
      const C = candidates(game);

      // 真球绝不能被排除
      if (C.indexOf(fake) === -1) {
        report.ok = false;
        report.reason = `候选集丢失真球 fake=${fake}`;
        break;
      }
      if (C.length === 1) {
        report.maxSteps = Math.max(report.maxSteps, game.history.length);
        report.paths++;
        continue;
      }
      if (game.history.length >= bound) {
        report.ok = false;
        report.reason = `fake=${fake} 超过 ${bound} 步仍未唯一`;
        break;
      }
      const w = nextWeighing(C, N);
      if (!w) {
        report.ok = false;
        report.reason = `fake=${fake} 无可行称量`;
        break;
      }
      for (const r of [0, 0.99]) { // 分别代表本轮偏重、偏轻
        const next = { N, fake, history: game.history.slice() };
        weigh(next, w.left, w.right, () => r);
        stack.push(next);
      }
    }
  }
  return report;
}

/* ============================================================
 *  内部辅助函数
 * ============================================================ */

/**
 * 预测某球为假球且轻重为 heavy 时，某次称量应有的结果
 * @returns {-1|0|1} 1=左重，0=平衡，-1=右重
 */
function predictOutcome(entry, ball, heavy) {
  if (entry.left.indexOf(ball) !== -1) return heavy ? 1 : -1;
  if (entry.right.indexOf(ball) !== -1) return heavy ? -1 : 1;
  return 0;
}

/**
 * 校验一次称量是否物理可行
 * @returns {string|null} 错误码：not-array / range / duplicate / empty / unbalanced
 */
function validateWeighing(N, left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return 'not-array';
  const seen = new Set();
  for (const arr of [left, right]) {
    for (const b of arr) {
      if (!Number.isInteger(b) || b < 0 || b >= N) return 'range';
      if (seen.has(b)) return 'duplicate';
      seen.add(b);
    }
  }
  if (left.length + right.length === 0) return 'empty';
  if (left.length !== right.length) return 'unbalanced';
  return null;
}

// 暴露到全局（浏览器环境），供后续 ui.js / main.js 调用
if (typeof window !== 'undefined') {
  window.DragonGame = {
    MODES,
    minWeighingsRandom,
    minWeighingsByMode,
    createGame,
    weigh,
    candidates,
    settle,
    nextWeighing,
    autoSolve,
    verifyRandomMode,
  };
}
// Node 环境导出（供单元测试使用）
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MODES,
    minWeighingsRandom,
    minWeighingsByMode,
    createGame,
    weigh,
    candidates,
    settle,
    nextWeighing,
    autoSolve,
    verifyRandomMode,
  };
}
