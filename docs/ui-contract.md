# UI / DOM / CSS 契约（C → B）

> **本文件是开发C与开发B之间的强制接口约定。**
> 开发C必须按此契约提供 `index.html` 的 DOM 结构和 `style.css` 的类名；
> 开发B必须按此契约操作 DOM。任何增删改必须由 C、B 协商并同步更新本文档。

---

## 一、DOM 元素 ID 清单

开发B 在 `ui.js` 中通过 `getElementById` 访问以下元素，开发C 必须在 `index.html` 中提供，**ID 拼写必须完全一致**。

| ID | 类型 | 用途 |
|----|------|------|
| `n-input` | `<input type="number">` | 球数 N 输入框 |
| `start-btn` | `<button>` | 开始求解按钮 |
| `auto-btn` | `<button class="mode-btn">` | 自动演示模式切换 |
| `interactive-btn` | `<button class="mode-btn">` | 互动模式切换 |
| `balls-container` | `<div>` | 球列表容器，B 动态往里塞 `.ball` |
| `balance-svg` | `<svg>` | 天平 SVG 根元素 |
| `lever-group` | `<g>` | 杠杆+托盘组合，B 通过切换类名实现倾斜 |
| `left-pan` | `<g>` | 左盘组 |
| `right-pan` | `<g>` | 右盘组 |
| `left-pan-count` | `<text>` | 左盘球数显示 |
| `right-pan-count` | `<text>` | 右盘球数显示 |
| `steps-panel` | `<div>` | 称量步骤面板，B 动态往里塞 `.step-item` |
| `result-area` | `<div>` | 结论显示区 |
| `feedback-buttons` | `<section>` | 互动模式反馈按钮容器 |
| `feedback-label` | `<span>` | 动态反馈提示文本（B 每次设为"第 X 次称量结果："，兼作当前称量次数标注） |
| `feedback-left` | `<button>` | 反馈"左重" |
| `feedback-balance` | `<button>` | 反馈"平衡" |
| `feedback-right` | `<button>` | 反馈"右重" |
| `feedback-back` | `<button>` | 返回上一步（B 通过 `disabled` 属性控制可用性：第一步时禁用） |

**B 动态生成的元素 ID（C 无需在 HTML 中写，但样式要匹配类名）：**
- `ball-{i}`：第 i 个球（i 从 0 开始），类名 `.ball`
- `step-{j}`：第 j 步，类名 `.step-item`
- `outcome-{j}`：第 j 步结果文本

---

## 二、CSS 类名清单

开发C 必须在 `style.css` 中定义以下类，开发B 通过 `classList.add/remove` 切换。

### 2.1 球相关

| 类名 | 用途 | 建议视觉 |
|------|------|----------|
| `.ball` | 球的基础样式 | 圆形、灰色、带编号 |
| `.ball-left` | 当前称量在左盘 | 橙色 |
| `.ball-right` | 当前称量在右盘 | 蓝色 |
| `.ball-off` | 当前称量不上秤 | 绿色、半透明 |
| `.ball-fake` | 最终判定的假球 | 红色、脉冲动画、放大 |

### 2.2 天平倾斜

`#lever-group` 通过切换以下类实现旋转：

| 类名 | 变换 | 含义 |
|------|------|------|
| `.tilt-left` | `transform: rotate(8deg)` | 左重（左端下沉） |
| `.tilt-right` | `transform: rotate(-8deg)` | 右重（右端下沉） |
| `.tilt-neutral` | `transform: rotate(0deg)` | 平衡 |

**必须设置：** `#lever-group { transform-origin: 200px 90px; transition: transform 0.8s ...; }`
（支点坐标由 SVG viewBox `0 0 400 260` 决定，若 C 修改了 viewBox，需同步更新 transform-origin）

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
| `.pan-off` | 不上秤分组文本（绿色） |

### 2.4 模式按钮

| 类名 | 用途 |
|------|------|
| `.mode-btn` | 模式按钮基础样式 |
| `.active` | 当前选中的模式按钮（B 通过 `classList.toggle('active')` 切换） |

---

## 三、SVG 天平结构约定

`index.html` 中的 SVG 结构必须满足（C 可调整外观，但层次关系与 ID 不可变）：

```
<svg id="balance-svg" viewBox="0 0 400 260">
  <!-- 底座、立柱（不随杠杆旋转） -->
  <g id="lever-group">          <!-- 整体旋转 -->
    <line .../>                 <!-- 杠杆横梁 -->
    <g id="left-pan">           <!-- 左盘 -->
      <line .../>
      <ellipse .../>
      <text id="left-pan-count">0</text>
    </g>
    <g id="right-pan">          <!-- 右盘 -->
      <line .../>
      <ellipse .../>
      <text id="right-pan-count">0</text>
    </g>
  </g>
  <!-- 支点（不随杠杆旋转） -->
</svg>
```

**注意：** `lever-group` 绕 `(200, 90)` 旋转，左右盘挂点分别为 `(60, 90)` 和 `(340, 90)`。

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
