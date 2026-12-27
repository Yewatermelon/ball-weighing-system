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
 *       自动演示使用可手动推进的定时器，验证切换模式时的清理。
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
  Object.assign(getOrCreate('n-input'), { min: '3', max: '500' });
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
function loadUI(doc, hooks = {}) {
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
  return loader(win, doc, hooks.alert || noopAlert, hooks.setTimeout || noopTimer, hooks.clearTimeout || noopClear);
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

section('输入范围与开始前的操作');

{
  const doc = buildMockDocument();
  let alerts = 0;
  const UI = loadUI(doc, { alert: () => alerts++ });
  UI.init();
  setModeInteractive(doc);
  assert(doc.getElementById('feedback-left').disabled, '开始前反馈禁用');
  feedback(doc, 1);
  assert(doc.getElementById('feedback-back').disabled, '开始前反馈不改变进度');
  for (const n of ['', 2, -1, 12.9, '3e2', 501, '999999999']) {
    const before = alerts;
    startSolve(doc, n);
    assertEq(alerts, before + 1, `拒绝非法输入 "${n}"`);
  }
  assertEq(doc.getElementById('steps-panel').children.length, 0, '无效输入不渲染步骤');
  startSolve(doc, 3);
  feedback(doc, 1);
  startSolve(doc, 501);
  assertEq(textOf(doc, 'outcome-0'), '结果：左重', '输入错误保留原结果');
  feedback(doc, 0);
  assert(hasClass(doc, 'step-1', 'step-done'), '输入错误后原局仍可完成');
  startSolve(doc, 500);
  assertEq(textOf(doc, 'ball-499'), 500, '允许上限500球');
}

section('矛盾反馈、完成后修改与连续撤回');
{
  const doc = buildMockDocument();
  loadUI(doc).init();
  setModeInteractive(doc);
  startSolve(doc, 12);
  for (let i = 0; i < 3; i++) feedback(doc, 0);
  assert(htmlOf(doc, 'result-area').includes('无法判定'), '全平衡判定为矛盾');
  assertEq(textOf(doc, 'feedback-label'), '已完成 3 次称量', '不提示第4次');
  assert(doc.getElementById('feedback-left').disabled, '称量次数用尽后禁止继续反馈');
  goBack(doc);
  assertEq(textOf(doc, 'outcome-2'), '—', '撤回清除旧结果');
  assert(!doc.getElementById('feedback-left').disabled, '撤回后可继续反馈');
  feedback(doc, 1);
  assert(hasClass(doc, 'ball-11', 'ball-fake'), '纠正后成功判定');
  assert(hasClass(doc, 'step-2', 'step-done') && !hasClass(doc, 'step-2', 'step-active'), '最后一步标记完成');
  assert(!doc.getElementById('feedback-back').disabled && doc.getElementById('feedback-buttons').style.display === 'flex', '成功后可撤回');
  goBack(doc);
  goBack(doc);
  assert(!hasClass(doc, 'ball-11', 'ball-fake'), '撤回后清除答案标记');
  assertEq(textOf(doc, 'outcome-1'), '—', '第二步清空');
  assertEq(textOf(doc, 'outcome-2'), '—', '第三步保持清空');
  assertEq(textOf(doc, 'outcome-0'), '结果：平衡', '第一步保留');
}

section('自动演示切换模式与结束');
{
  const doc = buildMockDocument();
  const timers = new Map();
  let id = 0;
  loadUI(doc, {
    setTimeout(fn) { timers.set(++id, fn); return id; },
    clearTimeout(key) { timers.delete(key); },
  }).init();
  function advance() {
    const [key, fn] = timers.entries().next().value;
    timers.delete(key);
    fn();
  }
  startSolve(doc, 12);
  advance();
  setModeInteractive(doc);
  assertEq(timers.size, 0, '切换模式取消尚未执行的倾斜动画');
  assert(!doc.getElementById('interactive-guide').hidden && htmlOf(doc, 'result-area').includes('心中选定'), '切换互动模式立即提示选择球号和轻重');
  assert(!doc.getElementById('feedback-example').hidden && doc.getElementById('steps-panel').hidden, '开始前显示反馈对照表');
  startSolve(doc, 12);
  assert(doc.getElementById('feedback-example').hidden && !doc.getElementById('steps-panel').hidden, '开始后对照表让位给称量步骤');
  click(doc, 'auto-btn');
  setModeInteractive(doc);
  assertEq(textOf(doc, 'left-pan-count'), '0', '切换清空天平');
  assert(doc.getElementById('feedback-right').disabled, '切换后等待重新开始');
  click(doc, 'auto-btn');
  assert(doc.getElementById('interactive-guide').hidden, '回到自动演示后隐藏互动提示');
  startSolve(doc, 3);
  startSolve(doc, 3);
  assertEq(timers.size, 1, '重复开始只保留一个计时器');
  advance();
  assert(hasClass(doc, 'step-0', 'step-done'), '第一步公布结果并暂停展示');
  advance();
  assert(hasClass(doc, 'step-1', 'step-active'), '第二步预览分组');
  advance();
  assertEq(timers.size, 0, '播放完毕无计时器');
  assert(hasClass(doc, 'step-1', 'step-done'), '自动演示最后一步标记完成');
  assert(htmlOf(doc, 'result-area').includes('假球是'), '自动演示给出结论');
}

section('指定假球、暂停、变速、单步和同例重播');
{
  const doc = buildMockDocument();
  const get = id => doc.getElementById(id);
  let pending = null, alerts = 0;
  loadUI(doc, {
    setTimeout(fn, ms) {
      assert(!pending, '只有一个待执行的计时器');
      pending = { fn, ms };
      return pending;
    },
    clearTimeout(key) { if (key === pending) pending = null; },
    alert() { alerts++; },
  }).init();
  get('fixed-case').checked = true;
  get('fake-number').value = '13';
  get('fake-weight').value = 'light';
  get('matrix-panel').open = true;
  startSolve(doc, 12);
  assertEq(alerts, 1, '假球编号不得超过球数');
  get('fake-number').value = '6';
  startSolve(doc, 12);
  assertEq(textOf(doc, 'remaining-count'), '24 / 24', '开始有 24 种可能');
  const normal = pending.ms;
  get('speed').value = '2';
  get('speed').listeners.change();
  assertEq(pending.ms, normal / 2, '倍速即时生效');
  get('speed').value = '0.5';
  get('speed').listeners.change();
  assertEq(pending.ms, normal * 2, '半速即时生效');
  click(doc, 'play-btn');
  assertEq(pending, null, '暂停清除计时器');
  click(doc, 'next-btn');
  assertEq(textOf(doc, 'trace'), '24 → 8', '单步缩减候选');
  assert(hasClass(doc, 'ball-5', 'light'), '6 号可能偏轻');
  assert(hasClass(doc, 'ball-0', 'heavy'), '1 号可能偏重');
  assert(hasClass(doc, 'ball-8', 'real'), '9 号为真球');
  click(doc, 'play-btn');
  assert(!!pending, '继续时恢复计时');
  click(doc, 'prev-btn');
  assertEq(pending, null, '回退后暂停');
  assertEq(textOf(doc, 'remaining-count'), '24 / 24', '回退恢复全部可能');
  for (let i = 0; i < 3; i++) click(doc, 'next-btn');
  assert(htmlOf(doc, 'result-area').includes('6</b> 号，偏轻'), '按指定球和轻重判定');
  assert(htmlOf(doc, 'matrix-body').includes('class="match" id="signature-5"'), '矩阵高亮匹配的行');
  assert(textOf(doc, 'matrix-explanation').includes('互为相反数'), '偏轻给出相反数解释');
  assertEq(textOf(doc, 'remaining-count'), '1 / 24', '最终只剩一种可能');
  get('fake-number').value = '1';
  get('fake-weight').value = 'heavy';
  click(doc, 'replay-btn');
  assertEq(textOf(doc, 'trace'), '', '重播清空推理过程');
  assert(!htmlOf(doc, 'matrix-body').includes('class="match"'), '重播清除匹配结果');
  for (let i = 0; i < 3; i++) click(doc, 'next-btn');
  assert(htmlOf(doc, 'result-area').includes('6</b> 号，偏轻'), '重播不受新设置影响');
  startSolve(doc, 12);
  for (let i = 0; i < 3; i++) click(doc, 'next-btn');
  assert(textOf(doc, 'matrix-explanation').includes('相同，判为偏重'), '重新求解使用新设置');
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
