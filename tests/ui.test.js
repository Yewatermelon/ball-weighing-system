/**
 * ui.test.js —— UI 交互逻辑单元测试
 *
 * 测试目标：基础功能 3/5/6/7 + 天平倾斜方向正确性
 *   3. 步骤显示称量结果（左重/平衡/右重）
 *   5. 高亮"当前将要进行"的步骤（非已执行的上一步）
 *   6. 标注当前称量次数
 *   7. 返回上一步并重新选择结果
 *   + 天平 tilt 类与 outcome 的映射正确性
 *
 * 方案：最小 DOM mock + 真实 algorithm.js（通过 new Function 注入），
 *       模拟互动模式的点击事件链，验证 DOM 状态变化。
 *       互动模式不依赖 setTimeout/Math.random，无需 mock 定时器。
 *
 * 运行：node tests/ui.test.js
 */

const fs = require('fs');
const path = require('path');
const algo = require(path.join(__dirname, '..', 'js', 'algorithm.js'));

/* ============================================================
 * 断言工具
 * ============================================================ */
let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; }
  else { fail++; console.error(`  ✗ ${msg}`); }
}
function assertEq(actual, expected, msg) {
  if (actual === expected) { pass++; }
  else {
    fail++;
    console.error(`  ✗ ${msg}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`);
  }
}
function section(title) {
  console.log(`\n--- ${title} ---`);
}

/* ============================================================
 * 最小 DOM mock
 * ============================================================ */
class MockElement {
  constructor(tag) {
    this.tagName = tag || 'div';
    this.id = '';
    this._className = '';
    this.textContent = '';
    this.innerHTML = '';
    this.style = {};
    this.disabled = false;
    this.value = '';
    this._classList = new Set();
    this.listeners = {};
    this.children = [];
  }
  get className() { return this._className; }
  set className(v) {
    this._className = String(v);
    // className 覆盖时同步 classList（ui.js 混用 className= 和 classList.add）
    this._classList = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get classList() {
    const self = this;
    return {
      add: (...args) => args.forEach(c => self._classList.add(c)),
      remove: (...args) => args.forEach(c => self._classList.delete(c)),
      toggle: (c, force) => {
        if (force === true) self._classList.add(c);
        else if (force === false) self._classList.delete(c);
        else self._classList.has(c) ? self._classList.delete(c) : self._classList.add(c);
      },
      contains: (c) => self._classList.has(c)
    };
  }
  addEventListener(event, cb) { this.listeners[event] = cb; }
  appendChild(child) { this.children.push(child); return child; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

function buildMockDocument() {
  const elements = {};
  function getOrCreate(id) {
    if (!elements[id]) {
      elements[id] = new MockElement(id.includes('btn') || id.includes('feedback') ? 'button' : 'div');
      elements[id].id = id;
    }
    return elements[id];
  }
  return {
    _elements: elements,
    getElementById: (id) => getOrCreate(id),
    createElement: (tag) => {
      const el = new MockElement(tag);
      // id setter 时注册
      Object.defineProperty(el, 'id', {
        get() { return this._id || ''; },
        set(v) {
          this._id = v;
          if (v) elements[v] = this;
        },
        configurable: true
      });
      return el;
    }
  };
}

/* ============================================================
 * 加载 ui.js（注入 mock 全局）
 * ============================================================ */
function loadUI(doc) {
  const win = { BallAlgorithm: algo };
  const noopAlert = () => {};
  const noopTimer = () => 0;
  const noopClear = () => {};
  const uiCode = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'ui.js'), 'utf8'
  );
  // ui.js 顶层是 `const UI = (function(){...})()`，追加 return UI 取出
  const loader = new Function(
    'window', 'document', 'alert', 'setTimeout', 'clearTimeout',
    uiCode + '\nreturn UI;'
  );
  return loader(win, doc, noopAlert, noopTimer, noopClear);
}

/* ============================================================
 * 交互模拟辅助
 * ============================================================ */
function click(doc, id) {
  doc.getElementById(id).listeners.click();
}

function setModeInteractive(doc) { click(doc, 'interactive-btn'); }
function startSolve(doc, n) {
  doc.getElementById('n-input').value = String(n);
  click(doc, 'start-btn');
}
function feedback(doc, outcome) {
  // outcome: 1=左重, 0=平衡, -1=右重
  const map = { 1: 'feedback-left', 0: 'feedback-balance', '-1': 'feedback-right' };
  click(doc, map[outcome]);
}
function goBack(doc) { click(doc, 'feedback-back'); }

function hasClass(doc, id, cls) {
  return doc.getElementById(id).classList.contains(cls);
}
function textOf(doc, id) {
  return doc.getElementById(id).textContent;
}

/* ============================================================
 * 测试用例
 * ============================================================ */
console.log(`${'='.repeat(50)}`);
console.log('UI 交互逻辑单元测试');
console.log(`${'='.repeat(50)}`);

/* --- 基础功能3：步骤显示称量结果 --- */
section('基础功能3：步骤显示称量结果');

{
  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  setModeInteractive(doc);
  startSolve(doc, 12);

  // 初始所有步骤结果为 "—"
  assertEq(textOf(doc, 'outcome-0'), '—', '初始 outcome-0 为 —');
  assertEq(textOf(doc, 'outcome-1'), '—', '初始 outcome-1 为 —');

  // 反馈第1次=左重
  feedback(doc, 1);
  assertEq(textOf(doc, 'outcome-0'), '结果：左重', '反馈左重后 outcome-0 显示"结果：左重"');

  // 反馈第2次=平衡
  feedback(doc, 0);
  assertEq(textOf(doc, 'outcome-1'), '结果：平衡', '反馈平衡后 outcome-1 显示"结果：平衡"');

  // 反馈第3次=右重
  feedback(doc, -1);
  assertEq(textOf(doc, 'outcome-2'), '结果：右重', '反馈右重后 outcome-2 显示"结果：右重"');
}

/* --- 基础功能5：高亮当前将要进行的步骤 --- */
section('基础功能5：高亮当前将要进行的步骤');

{
  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  setModeInteractive(doc);
  startSolve(doc, 12);

  // 初始：第1步高亮（将要进行），其余未开始
  assert(hasClass(doc, 'step-0', 'step-active'), '初始 step-0 高亮（将要进行）');
  assert(!hasClass(doc, 'step-0', 'step-done'), '初始 step-0 不是 done');
  assert(!hasClass(doc, 'step-1', 'step-active') && !hasClass(doc, 'step-1', 'step-done'), '初始 step-1 未开始');

  // 反馈第1次后：step-0 变 done，step-1 变 active
  feedback(doc, 1);
  assert(hasClass(doc, 'step-0', 'step-done'), '反馈第1次后 step-0 变 done');
  assert(!hasClass(doc, 'step-0', 'step-active'), '反馈第1次后 step-0 不再 active');
  assert(hasClass(doc, 'step-1', 'step-active'), '反馈第1次后 step-1 高亮（将要进行）');
  assert(!hasClass(doc, 'step-1', 'step-done'), '反馈第1次后 step-1 不是 done');

  // 反馈第2次后：step-1 变 done，step-2 变 active
  feedback(doc, 0);
  assert(hasClass(doc, 'step-1', 'step-done'), '反馈第2次后 step-1 变 done');
  assert(hasClass(doc, 'step-2', 'step-active'), '反馈第2次后 step-2 高亮');
  assert(!hasClass(doc, 'step-2', 'step-done'), '反馈第2次后 step-2 不是 done');
}

/* --- 基础功能6：标注当前称量次数 --- */
section('基础功能6：标注当前称量次数');

{
  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  setModeInteractive(doc);
  startSolve(doc, 12);

  // 初始：第1次
  assertEq(textOf(doc, 'feedback-label'), '第 1 次称量结果：', '初始 label 为"第 1 次称量结果："');
  assert(doc.getElementById('feedback-back').disabled === true, '初始上一步禁用（第一步）');

  // 反馈第1次后：label 变为第2次，back 可用
  feedback(doc, 1);
  assertEq(textOf(doc, 'feedback-label'), '第 2 次称量结果：', '反馈后 label 为"第 2 次称量结果："');
  assert(doc.getElementById('feedback-back').disabled === false, '反馈后上一步可用');

  // 反馈第2次后：label 变为第3次
  feedback(doc, 0);
  assertEq(textOf(doc, 'feedback-label'), '第 3 次称量结果：', 'label 为"第 3 次称量结果："');
  assert(doc.getElementById('feedback-back').disabled === false, '第3步时上一步仍可用');
}

/* --- 基础功能7：返回上一步并重新选择结果 --- */
section('基础功能7：返回上一步并重新选择结果');

{
  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  setModeInteractive(doc);
  startSolve(doc, 12);

  // 反馈1次：第1次=左重
  feedback(doc, 1);
  assertEq(textOf(doc, 'outcome-0'), '结果：左重', '返回前 outcome-0 为左重');
  assertEq(textOf(doc, 'feedback-label'), '第 2 次称量结果：', '反馈1次后 label 为第2次');

  // 返回上一步（回到第1步）
  goBack(doc);
  assertEq(textOf(doc, 'feedback-label'), '第 1 次称量结果：', '返回后 label 回到第1次');
  assert(hasClass(doc, 'step-0', 'step-active'), '返回后 step-0 重新变 active');
  assert(!hasClass(doc, 'step-0', 'step-done'), '返回后 step-0 不再是 done');
  assert(doc.getElementById('feedback-back').disabled === true, '返回到第一步后上一步禁用');

  // 重新选择第1次=平衡，覆盖原结果
  feedback(doc, 0);
  assertEq(textOf(doc, 'outcome-0'), '结果：平衡', '重新选择后 outcome-0 被覆盖为平衡');
  assert(hasClass(doc, 'step-0', 'step-done'), '重新选择后 step-0 变 done');
  assert(hasClass(doc, 'step-1', 'step-active'), '重新选择后 step-1 变 active');
}

/* --- 天平倾斜方向正确性 --- */
section('天平倾斜方向正确性');

{
  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  setModeInteractive(doc);
  startSolve(doc, 12);

  // 左重 → tilt-left
  feedback(doc, 1);
  assert(hasClass(doc, 'lever-group', 'tilt-left'), '反馈左重 → lever 有 tilt-left');
  assert(!hasClass(doc, 'lever-group', 'tilt-right'), '反馈左重 → 无 tilt-right');

  // 返回第1步，重新反馈右重
  goBack(doc);
  feedback(doc, -1);
  assert(hasClass(doc, 'lever-group', 'tilt-right'), '反馈右重 → lever 有 tilt-right');
  assert(!hasClass(doc, 'lever-group', 'tilt-left'), '反馈右重 → 无 tilt-left');

  // 返回第1步，重新反馈平衡
  goBack(doc);
  feedback(doc, 0);
  assert(hasClass(doc, 'lever-group', 'tilt-neutral'), '反馈平衡 → lever 有 tilt-neutral');
}

/* --- N<3 边界处理 --- */
section('N<3 边界处理');

{
  const doc = buildMockDocument();
  let alerted = false;
  const uiCode = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'ui.js'), 'utf8'
  );
  const loader = new Function(
    'window', 'document', 'alert', 'setTimeout', 'clearTimeout',
    uiCode + '\nreturn UI;'
  );
  const UI = loader(
    { BallAlgorithm: algo },
    doc,
    () => { alerted = true; },
    () => 0,
    () => {}
  );
  UI.init();
  setModeInteractive(doc);
  doc.getElementById('n-input').value = '2';
  click(doc, 'start-btn');
  assert(alerted, 'N=2 时触发 alert 提示');
  // steps-panel 应为空（未执行 renderSteps）
  assertEq(doc.getElementById('steps-panel').children.length, 0, 'N=2 时不生成步骤项');
}

function htmlOf(doc, id) {
  return doc.getElementById(id).innerHTML;
}

/* --- 完整互动流程：判定正确性 --- */
section('完整互动流程：判定正确性');

{
  const N = 12;
  const k = algo.minWeighings(N);
  const maxSigs = algo.buildSignatures(k);
  const sigs = algo.selectBalancedSubset(maxSigs, N);
  const weighings = algo.getWeighings(sigs);

  // 选定假球=球5，偏重，计算每步正确 outcome
  const fakeBall = 5, fakeHeavy = true;
  const correctOutcomes = [];
  for (let j = 0; j < k; j++) {
    const sig = sigs[fakeBall][j];
    correctOutcomes.push(fakeHeavy ? sig : -sig);
  }

  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  setModeInteractive(doc);
  startSolve(doc, N);

  // 逐步反馈正确 outcome
  for (let j = 0; j < k; j++) {
    feedback(doc, correctOutcomes[j]);
  }

  // 验证结论（setResult 用 innerHTML）
  const resultHtml = htmlOf(doc, 'result-area');
  assert(
    resultHtml.includes('假球是') && resultHtml.includes('6') && resultHtml.includes('重'),
    `完整流程：结论为"假球是 6 号，偏重"（实际: ${resultHtml}）`
  );
  assert(hasClass(doc, 'ball-5', 'ball-fake'), '完整流程：球5 标记为 ball-fake');
}

/* --- 完整互动流程：偏轻判定 --- */
section('完整互动流程：偏轻判定');

{
  const N = 13;
  const k = algo.minWeighings(N);
  const maxSigs = algo.buildSignatures(k);
  const sigs = algo.selectBalancedSubset(maxSigs, N);

  const fakeBall = 0, fakeHeavy = false;
  const correctOutcomes = [];
  for (let j = 0; j < k; j++) {
    const sig = sigs[fakeBall][j];
    correctOutcomes.push(fakeHeavy ? sig : -sig);
  }

  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  setModeInteractive(doc);
  startSolve(doc, N);

  for (let j = 0; j < k; j++) {
    feedback(doc, correctOutcomes[j]);
  }

  const resultHtml = htmlOf(doc, 'result-area');
  assert(
    resultHtml.includes('假球是') && resultHtml.includes('1') && resultHtml.includes('轻'),
    `偏轻流程：结论为"假球是 1 号，偏轻"（实际: ${resultHtml}）`
  );
}

/* --- 互动模式全程不暴露反馈按钮的自动模式行为 --- */
section('自动模式：反馈按钮隐藏');

{
  const doc = buildMockDocument();
  const UI = loadUI(doc);
  UI.init();
  // 默认自动模式
  startSolve(doc, 12);
  assert(
    doc.getElementById('feedback-buttons').style.display === 'none',
    '自动模式下反馈按钮区隐藏'
  );
}

/* ============================================================
 * 汇总
 * ============================================================ */
console.log(`\n${'='.repeat(50)}`);
console.log(`通过: ${pass}  失败: ${fail}`);
console.log(`${'='.repeat(50)}`);
if (fail > 0) process.exit(1);
