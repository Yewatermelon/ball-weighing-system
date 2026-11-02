# 三人分工说明

## 分工总览

| 角色 | 负责文件 | 核心职责 | 依赖 | 被依赖 |
|------|----------|----------|------|--------|
| **开发A — 算法工程师** | `js/algorithm.js` | 签名构造、称量方案生成、假球判定 | 无 | B |
| **开发B — 交互工程师** | `js/ui.js`, `js/main.js` | 球渲染、天平动画、步骤回放、双模式逻辑 | A 的 API、C 的 DOM | 无 |
| **开发C — 页面工程师** | `index.html`, `style.css` | 页面布局、SVG 天平静态结构、视觉样式 | 无 | B |

> **关键原则**：A 和 C 可完全并行开发（互不依赖）；B 依赖 A 的函数签名和 C 的 DOM 结构，因此 B 可先阅读两份契约文档，用 Mock 数据先行开发，待 A、C 交付后替换为真实实现。

---

## 开发A 任务详情

### 交付物
`js/algorithm.js`

### 任务目标
实现多球称量问题的核心算法，对外暴露 5 个函数（详见 `api-contract.md`）：
1. `minWeighings(N)` — 最少称量次数
2. `buildSignatures(k)` — 最大签名集构造
3. `selectBalancedSubset(signatures, N)` — 选出 N 个平衡签名
4. `getWeighings(sigs)` — 生成称量方案
5. `solve(sigs, outcomes)` — 判定假球

### 约束
- **纯逻辑模块**：不得使用 `document`、`window`（暴露 API 除外）、`alert` 等 DOM/浏览器 API。
- 所有对外函数的**签名、参数类型、返回值结构**必须与 `api-contract.md` 完全一致，不得擅自修改。
- 内部辅助函数（`genAll`、`constructF`、`constructT` 等）可自由实现。
- 通过 `window.BallAlgorithm = {...}` 暴露到全局。

### 自测用例（A 自行验证）
- `minWeighings(3) === 2`，`minWeighings(12) === 3`，`minWeighings(13) === 4`
- `buildSignatures(2)` 返回 3 个签名，每列和为 0
- `buildSignatures(3)` 返回 12 个签名，每列和为 0
- 对任意 N，`solve` 能正确判定（可用随机假球模拟验证）

---

## 开发B 任务详情

### 交付物
`js/ui.js`, `js/main.js`

### 任务目标
实现界面交互与动画，调用 algorithm.js 的 API 完成完整求解流程。

### 核心功能
1. **球渲染**：在 `#balls-container` 中生成 N 个编号球。
2. **天平动画**：通过切换 `#lever-group` 的 `.tilt-left / .tilt-right / .tilt-neutral` 类实现倾斜。
3. **步骤回放**：在 `#steps-panel` 渲染 k 次称量的分组，高亮当前步骤。
4. **球状态着色**：按当前称量将球标记为 `.ball-left / .ball-right / .ball-off`，最终假球标记 `.ball-fake`。
5. **自动模式**：随机选定假球，逐步模拟称量并自动给出结果。
6. **互动模式**：显示反馈按钮，接收用户点击"左重/平衡/右重"，逐步求解。

### 约束
- 调用算法 API 时**必须**使用 `api-contract.md` 中定义的函数名与参数。
- 操作的 DOM 元素 ID、CSS 类名**必须**与 `ui-contract.md` 一致。
- 不修改 `index.html` 和 `style.css`（如发现契约缺失，与 C 协商后更新契约文档）。
- `main.js` 仅作为入口，调用 `UI.init()`。

### 自测用例（B 自行验证）
- 用 Mock 假数据替换 `BallAlgorithm`，验证球渲染、天平倾斜、步骤高亮逻辑正确。
- 接入真实 algorithm.js 后，验证自动模式可正确找出假球。

---

## 开发C 任务详情

### 交付物
`index.html`, `style.css`

### 任务目标
提供页面结构与视觉样式，为 B 的交互逻辑提供 DOM 挂载点。

### 核心内容
1. **页面四区布局**：控制区、天平区、球列表区、步骤/结果区。
2. **SVG 天平**：包含 `#lever-group`（含 `#left-pan`、`#right-pan`）、支点、底座。
3. **CSS 动画**：`.tilt-left / .tilt-right / .tilt-neutral` 控制杠杆旋转（`transform-origin: 200px 90px`）。
4. **球与步骤样式**：`.ball`、`.ball-fake`、`.ball-left`、`.ball-right`、`.ball-off`、`.step-item`、`.step-active`、`.step-done` 等。

### 约束
- 所有 B 依赖的元素 ID 和类名**必须**按 `ui-contract.md` 提供（不得缺漏、不得改名）。
- 不修改 `js/` 下任何文件。
- 页面需响应式，SVG 用 `viewBox` 自适应宽度。

### 自测用例（C 自行验证）
- 打开 `index.html`，页面布局正常，天平静态显示正确。
- 手动切换 `#lever-group` 的类名，天平能正确倾斜。

---

## 并行开发策略

```
时间线 ──────────────────────────────────────────────►

A:  [===== algorithm.js =====]─── 交付 ──┐
                                         │
C:  [===== index.html + style.css =====]─┤── 合并联调 ──►
                                         │
B:        [读契约 + Mock 开发]──[接真实API]┘
```

1. **第 1 阶段**：A 写 algorithm.js，C 写 index.html + style.css，**完全并行**。
2. **第 2 阶段**：B 阅读 `api-contract.md` 和 `ui-contract.md`，用 Mock 对象（替代 `BallAlgorithm` 和假设的 DOM）开发 ui.js 逻辑。
3. **第 3 阶段**：A、C 交付后，B 将 Mock 替换为真实 API，联调。
4. **第 4 阶段**：三人共同验收。

> 由于契约已锁定，B 即使在 A、C 未交付时也能推进开发，不会阻塞进度。
