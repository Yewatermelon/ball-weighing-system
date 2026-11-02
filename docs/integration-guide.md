# 集成合并指南

> 本指南面向三位开发者在代码合并阶段的操作，确保三人代码合并后功能正确、无冲突。

---

## 一、合并前检查清单

每位开发者在提交自己负责的文件前，先确认：

### 开发A 自检
- [ ] `node tests/algorithm.test.js` 全部断言通过（覆盖 5 个 API、穷举 2N 种假球情形、边界与健壮性）
- [ ] 所有对外函数签名与 `api-contract.md` 完全一致
- [ ] 未使用任何 DOM API（`document`、`alert` 等）
- [ ] 已通过 `window.BallAlgorithm = {...}` 暴露 API（浏览器）与 `module.exports`（Node，供测试）

### 开发B 自测
- [ ] `ui.js` 中使用的所有 `getElementById` ID 均在 `ui-contract.md` 清单中
- [ ] 所有 `classList` 操作的类名均在 `ui-contract.md` 清单中
- [ ] 调用的算法函数名与 `api-contract.md` 一致
- [ ] `main.js` 正确调用 `UI.init()`
- [ ] `node tests/ui.test.js` 全部断言通过（覆盖步骤结果/高亮时机/称量次数/返回上一步/天平方向/判定正确性）

### 开发C 自测
- [ ] `index.html` 包含 `ui-contract.md` 中列出的所有 ID 元素
- [ ] `style.css` 定义了 `ui-contract.md` 中列出的所有类名
- [ ] SVG 结构层次与 `ui-contract.md` 第三节一致
- [ ] 脚本引入顺序为 algorithm → ui → main

---

## 二、合并步骤

1. **创建合并目录**，将三人文件放入标准结构：
   ```
   ball-weighing-system/
   ├── index.html
   ├── style.css
   ├── js/
   │   ├── algorithm.js
   │   ├── ui.js
   │   └── main.js
   ├── tests/
   │   └── algorithm.test.js   # 开发A 维护的算法单元测试
   └── docs/                   # 契约与协作文档
   ```

2. **不修改他人文件**，仅做拼接。如发现契约不一致，**先改契约文档，再改代码**，并通知相关人。

3. **打开 `index.html`**（直接双击或用本地服务器）进行联调。

---

## 三、联调测试用例

合并后必须通过以下测试（由三人共同执行）：

### 测试 1：算法正确性
```
N = 12，自动模式
预期：3 次称量，正确找出假球并判定轻重
```

### 测试 2：边界值
```
N = 3  → 2 次称量
N = 4  → 3 次称量
N = 13 → 4 次称量
```

### 测试 3：互动模式
```
心中选定 5 号球偏重，按系统提示逐次反馈
预期：系统在 k 步内判定"假球是 5 号，偏重"
```

### 测试 4：动画
```
每次称量时，天平倾斜方向与称量结果一致
假球最终有红色脉冲高亮
```

---

## 四、常见问题与解决

| 问题 | 可能原因 | 解决 |
|------|----------|------|
| 控制台报 `BallAlgorithm is not defined` | 脚本加载顺序错误 | 检查 `index.html` 中 script 顺序 |
| `getElementById` 返回 null | ID 拼写不一致或 HTML 缺元素 | 对照 `ui-contract.md` 检查 ID |
| 天平不倾斜 | `.tilt-*` 类未定义或 `transform-origin` 错误 | 检查 `style.css` 中 `#lever-group` 样式 |
| `solve` 返回 null | 签名构造或结果序列有误 | 用 console 打印 `signatures` 和 `outcomes` 核对 |
| 球数输入后无反应 | `start-btn` 事件未绑定 | 检查 `ui.js` 中 `init()` 的事件绑定 |

---

## 五、契约冲突处理流程

若合并时发现两人对同一契约点理解不同：

1. **停止合并**，不强行修改他人代码。
2. 以 `docs/` 下的契约文档为准，检查是哪一方偏离了契约。
3. 偏离方修正自己的代码以符合契约。
4. 若契约本身有缺陷，三人协商后**先更新契约文档**，再各自修正代码。

> **原则**：契约文档 > 个人代码理解。契约是合并的唯一准绳。
