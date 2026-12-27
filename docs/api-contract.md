# 算法 API 契约（A → B）

> **本文件是开发A与开发B之间的强制接口约定。**
> 开发A必须按此契约实现 `js/algorithm.js`；开发B必须按此契约调用。
> 任何对函数签名、参数、返回值的修改，必须由 A、B 双方协商并同步更新本文档。

---

## 模块暴露方式

`algorithm.js` 采用**双环境导出**：

- 浏览器环境：所有 API 挂载到全局对象，开发B 通过 `window.BallAlgorithm.xxx(...)` 或直接 `BallAlgorithm.xxx(...)` 调用：

```js
window.BallAlgorithm = {
  minWeighings,
  buildSignatures,
  selectBalancedSubset,
  getWeighings,
  solve,
  analyzePrefix
};
```

- Node 环境（仅用于单元测试，浏览器端无需关心）：`module.exports = { ... }` 同样导出这 6 个函数。

测试命令：`node tests/algorithm.test.js`（修改 algorithm.js 后必须重跑，全部断言通过方可交付）。

---

## 数据约定

- **球索引**：统一使用 **0-based**（0, 1, 2, ..., N-1）。界面显示时 +1 转为 1-based。
- **签名分量**：`1` = 放左盘，`-1` = 放右盘，`0` = 不上秤。
- **称量结果 outcome**：`1` = 左重，`0` = 平衡，`-1` = 右重。

---

## 1. minWeighings(N)

计算 N 球问题所需的最少称量次数。

```js
/**
 * @param {number} N - 球的总数（N >= 3）
 * @returns {number} k - 最少称量次数
 */
function minWeighings(N)
```

**示例：**
```js
minWeighings(3);   // 2
minWeighings(12);  // 3
minWeighings(13);  // 4
```

**边界行为：** `N < 3` 时返回 `0`（无解问题的防御性返回，开发B应在调用前校验 N ≥ 3）。

---

## 2. buildSignatures(k)

构造最大签名集，共 `M(k) = (3^k - 3) / 2` 个签名，每个签名是长度为 k 的向量。

```js
/**
 * @param {number} k - 称量次数
 * @returns {number[][]} signatures - M(k) × k 的矩阵，元素 ∈ {-1, 0, 1}
 */
function buildSignatures(k)
```

**性质保证：**
- 每列（每次称量）中 `1` 的数量 === `-1` 的数量（天平平衡）。
- 任意两行不互为相反数（可区分）。
- 无全零行（每个球至少被称量一次）。

**示例（k=2，返回 3 个签名）：**
```js
[ [0, 1], [1, -1], [-1, 0] ]   // 列和均为 0
```

---

## 3. selectBalancedSubset(signatures, N)

从最大签名集中选出 N 个**列平衡**的签名。

```js
/**
 * @param {number[][]} signatures - buildSignatures(k) 的输出
 * @param {number} N - 需要的球数（N <= signatures.length）
 * @returns {number[][]} - N × k 的签名矩阵，每列 1 与 -1 数量相等
 */
function selectBalancedSubset(signatures, N)
```

**说明：**
- 当 `N === signatures.length` 时直接返回原集的副本；否则在"对径对 + 符号"空间中搜索出 N 个满足严格列平衡的签名。
- **严格列平衡对所有 N ≤ M(k) 均可达成**（列和必为 0，不存在"只能近似平衡"的 N）。
- **确定性保证**：相同输入多次调用返回完全相同的结果（界面逐步回放依赖此性质）。

**边界行为：** `N <= 0` 返回空数组；`N >= signatures.length` 返回原集副本（含 N 超出 M(k) 时的优雅降级，不抛异常）。

---

## 4. getWeighings(sigs)

根据签名矩阵生成 k 次称量的左右盘分组。

```js
/**
 * @param {number[][]} sigs - N × k 签名矩阵
 * @returns {Array<{left:number[], right:number[], off:number[]}>} weighings
 */
function getWeighings(sigs)
```

**返回值结构：**
- 数组长度为 k（称量次数）。
- 每个元素包含三个数组（球的 0-based 索引）：
  - `left`：放左盘的球
  - `right`：放右盘的球
  - `off`：不上秤的球
- 保证 `left.length === right.length`。

**示例：**
```js
// 某次称量
{ left: [0, 1, 2, 3], right: [4, 5, 6, 7], off: [8, 9, 10, 11] }
```

---

## 5. solve(sigs, outcomes)

根据 k 次称量的结果序列，判定假球及其轻重。

```js
/**
 * @param {number[][]} sigs - N × k 签名矩阵
 * @param {number[]} outcomes - k 次称量结果，元素 ∈ {-1, 0, 1}
 * @returns {{ball:number, isHeavy:boolean} | null}
 */
function solve(sigs, outcomes)
```

**返回值：**
- 成功：`{ ball: 假球索引(0-based), isHeavy: true(偏重)/false(偏轻) }`
- 无法判定：`null`

**返回 null 的全部情形**（开发B必须处理 null，不得假设必有结果）：
1. `sigs` 为空矩阵；
2. `outcomes` 不是数组、长度 ≠ k、或含 `{-1, 0, 1}` 之外的值（输入防御）；
3. `outcomes` 与所有签名及其相反数均不匹配——**互动模式下用户前后矛盾的反馈即属此类**（如先反馈第1次左重、后又给出与任何状态都不自洽的序列），此时界面应提示"反馈有误"而非展示结论。

**判定逻辑：**
- 若 `outcomes` 与某球签名完全一致 → 该球偏重。
- 若 `outcomes` 与某球签名的相反数完全一致 → 该球偏轻。

---

## 6. analyzePrefix(sigs, observed)

输入签名矩阵和已经公布的结果数组。结果数组长度为 0 到 k，元素为 +1、0 或 −1，未执行的步骤无需填充。返回 `{ states, counts }`。

- `states[i]` 为第 i 个球的推断状态。两种假设均符合时为 `pending`，仅偏重或仅偏轻时为 `heavy` 或 `light`，两者都被排除时为 `real`。
- `counts[0]` 为初始的 2N 种可能，`counts[t]` 为前 t 次称量后剩余的轻重假设数。若归零，界面提示反馈矛盾，不能据此宣称所有球都是真球。
- 回退时仅传入保留下来的结果。推断不读取自动演示中的隐藏答案。

## 调用流程（开发B参考）

```js
const N = 12;
const k = BallAlgorithm.minWeighings(N);                    // 3
const maxSigs = BallAlgorithm.buildSignatures(k);            // 12×3
const sigs = BallAlgorithm.selectBalancedSubset(maxSigs, N); // 12×3
const weighings = BallAlgorithm.getWeighings(sigs);          // 3 次称量

// 执行称量得到 outcomes（自动模拟或用户反馈）
const outcomes = [-1, 1, -1];
const { counts } = BallAlgorithm.analyzePrefix(sigs, outcomes); // [24, 8, 3, 1]
const result = BallAlgorithm.solve(sigs, outcomes);
// result = { ball: 5, isHeavy: false }，即 6 号偏轻
```

---

## 修改规则

- **禁止**单方面修改函数名、参数顺序、返回值结构。
- 如需新增 API，由 A 提出并写入本文档，B 确认后实现。
- 契约文档与代码不一致时，以本文档为准，并立即修正代码。
