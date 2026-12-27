# UI / DOM / CSS 契约（C → B）

> **本文件是开发C与开发B之间的强制接口约定。**
> 开发C必须按此契约提供 `index.html` 的 DOM 结构及 `common.css`、`solver.css` 的类名；
> 开发B必须按此契约操作 DOM。任何增删改必须由 C、B 协商并同步更新本文档。

---

## 一、DOM 元素 ID 清单

开发B 在 `ui.js` 中通过 `getElementById` 访问以下元素，开发C 必须在 `index.html` 中提供，**ID 拼写必须完全一致**。

| ID | 类型 | 用途 |
|----|------|------|
| `n-input` | `<input type="number" min="3" max="500" step="1" required>` | 普通求解球数，仅接受十进制整数字符串 |
| `start-btn` | `<button>` | 开始求解按钮 |
| `auto-btn` | `<button class="mode-btn">` | 自动演示模式切换 |
| `interactive-btn` | `<button class="mode-btn">` | 互动模式切换 |
| `interactive-guide` | `<ol>` | 切换到互动模式时立即展示三步玩法，在自动演示中隐藏 |
| `feedback-example` | `<table>` | 互动模式开始前展示假球位置和轻重对应的反馈，开始后切换为称量步骤 |
| `balls-container` | `<div>` | 球列表容器，B 动态往里塞 `.ball` |
| `balance-svg` | `<svg>` | 天平 SVG 根元素 |
| `lever-group` | `<g>` | 杠杆+托盘组合，B 通过切换类名实现倾斜 |
| `left-pan` | `<g>` | 左盘组 |
| `right-pan` | `<g>` | 右盘组 |
| `left-pan-count` | `<tspan>` | 左盘球数显示 |
| `right-pan-count` | `<tspan>` | 右盘球数显示 |
| `fixed-case`、`fake-number`、`fake-weight` | 复选框、数字框、下拉框 | 自动演示的指定案例 |
| `prev-btn`、`play-btn`、`next-btn`、`replay-btn`、`speed` | 按钮和下拉框 | 步进、暂停与继续、保持原案例重播、倍速 |
| `candidate-count`、`remaining-count`、`trace` | 文本 | 候选球数、剩余轻重假设数、数量变化 |
| `matrix-panel` | `<details>` | 展开时渲染签名表，唯一匹配行使用 `.match` |
| `steps-panel` | `<div>` | 称量步骤面板，B 动态往里塞 `.step-item` |
| `result-area` | `<div>` | 结论显示区 |
| `feedback-buttons` | `<section>` | 互动模式反馈按钮容器 |
| `feedback-label` | `<span>` | 未开始时提示开始，进行中显示“第 X 次称量结果”，结束后显示已完成次数 |
| `feedback-left` | `<button>` | 反馈"左重" |
| `feedback-balance` | `<button>` | 反馈"平衡" |
| `feedback-right` | `<button>` | 反馈"右重" |
| `feedback-back` | `<button>` | 未反馈时禁用，成功或矛盾后仍可撤回 |

**B 动态生成的元素 ID（C 无需在 HTML 中写，但样式要匹配类名）：**
- `ball-{i}`：第 i 个球（i 从 0 开始），类名 `.ball`
- `step-{j}`：第 j 步，类名 `.step-item`
- `outcome-{j}`：第 j 步结果文本

---

## 二、CSS 类名清单

三个页面先加载 `common.css`。求解页再加载 `solver.css`，单机和竞速页再加载 `style.css`。游戏页的 `js/game-board.js` 在控制器初始化前渲染共享面板，使用 `dg` 和 `race` 两种 ID 前缀。

### 2.1 球相关

| 类名 | 用途 | 建议视觉 |
|------|------|----------|
| `.ball` | 球的基础样式 | 圆形、灰色、带编号 |
| `.pending` | 偏轻与偏重均有可能 | 灰色 |
| `.heavy` | 可能偏重 | 红色上箭头 |
| `.light` | 可能偏轻 | 蓝色下箭头 |
| `.real` | 排除两种假设 | 绿色对勾 |
| `.ball-fake` | 最终判定的假球 | 金色高亮 |

### 2.2 天平倾斜

`#lever-group` 通过切换以下类实现旋转：

| 类名 | 变换 | 含义 |
|------|------|------|
| `.tilt-left` | `rotate(-8deg)` | 左重（左端下沉） |
| `.tilt-right` | `rotate(8deg)` | 右重（右端下沉） |
| `.tilt-neutral` | `transform: rotate(0deg)` | 平衡 |

横梁围绕支点旋转，左右托盘以相反角度旋转以保持水平。每盘至多 5 球时直接显示球号，超出时显示数量，编号见步骤区。

### 2.3 步骤面板

| 类名 | 用途 |
|------|------|
| `.step-item` | 单次称量的容器 |
| `.step-active` | 当前正在执行的称量（高亮） |
| `.step-done` | 已完成的称量（变暗） |
| `.step-title` | "第 X 次称量"标题 |
| `.step-detail` | 左/右/不上 分组详情容器 |
| `.step-outcome` | 该次称量结果文本 |
| `.pan-left` | 左盘分组文本（橙色） |
| `.pan-right` | 右盘分组文本（蓝色） |
| `.pan-off` | 不上秤分组文本（灰色） |

### 2.4 模式按钮

| 类名 | 用途 |
|------|------|
| `.mode-btn` | 模式按钮基础样式 |
| `.active` | 当前选中的模式按钮（B 通过 `classList.toggle('active')` 切换） |

---

## 三、SVG 天平结构约定

`index.html` 中的 SVG 结构必须满足（C 可调整外观，但层次关系与 ID 不可变）：

```
<svg id="balance-svg" viewBox="0 0 560 270">
  <!-- 底座、立柱（不随杠杆旋转） -->
  <g id="lever-group">          <!-- 整体旋转 -->
    <path .../>                 <!-- 杠杆横梁 -->
    <g id="left-pan">           <!-- 左盘 -->
      <use href="#pan"/><g id="left-load"></g>
      <text>左盘 · <tspan id="left-pan-count">0</tspan> 球</text>
    </g>
    <g id="right-pan">          <!-- 右盘 -->
      <use href="#pan"/><g id="right-load"></g>
      <text>右盘 · <tspan id="right-pan-count">0</tspan> 球</text>
    </g>
  </g>
  <!-- 支点（不随杠杆旋转） -->
</svg>
```

**注意：** `lever-group` 绕 `(280, 62)` 旋转，左右盘挂点分别为 `(104, 62)` 和 `(456, 62)`。

---

## 四、脚本加载顺序

`index.html` 末尾必须按以下顺序引入（B 依赖 A，main 依赖 B）：

```html
<script src="js/algorithm.js"></script>
<script src="js/ui.js"></script>
<script src="js/main.js"></script>
```

---

## 修改规则

- **禁止**单方面修改上述 ID 和类名。
- 若 B 需要新的 DOM 挂载点或样式类，由 B 提出，C 确认后写入本文档并实现。
- 若 C 修改了 SVG viewBox 或支点坐标，必须同步更新 `transform-origin` 并通知 B。
