/**
 * ui.js —— 多球称量系统界面交互与动画
 * 负责人：开发B（交互与动画工程师）
 *
 * 依赖：algorithm.js 暴露的 window.BallAlgorithm
 * 依赖的 DOM 结构（由开发C在 index.html 中提供，详见 docs/ui-contract.md）：
 *   #n-input, #start-btn, #auto-btn, #interactive-btn
 *   #balls-container, #balance-svg, #lever-group, #left-pan, #right-pan
 *   #steps-panel, #result-area
 *   #feedback-label, #feedback-left, #feedback-balance, #feedback-right, #feedback-back
 */

const UI = (function () {
  const Algo = window.BallAlgorithm;
  let N = 12, k = 3;
  let signatures = [];
  let weighings = [];
  let currentStep = 0;         // 当前"将要进行"的称量步骤下标（0-based），范围 0..k
  let mode = 'auto';           // 'auto' | 'interactive'
  let fakeBall = -1, fakeHeavy = true;
  let outcomes = [];
  let autoTimer = null;        // 自动播放定时器（防止重复开始导致的定时器泄漏）

  const OUTCOME_TEXT = { 1: '左重', 0: '平衡', '-1': '右重' };

  /* ---------- 初始化 ---------- */
  function init() {
    document.getElementById('start-btn').addEventListener('click', onStart);
    document.getElementById('auto-btn').addEventListener('click', () => setMode('auto'));
    document.getElementById('interactive-btn').addEventListener('click', () => setMode('interactive'));
    document.getElementById('feedback-left').addEventListener('click', () => onFeedback(1));
    document.getElementById('feedback-balance').addEventListener('click', () => onFeedback(0));
    document.getElementById('feedback-right').addEventListener('click', () => onFeedback(-1));
    document.getElementById('feedback-back').addEventListener('click', onBack);
    setMode('auto');
  }

  function setMode(m) {
    mode = m;
    document.getElementById('auto-btn').classList.toggle('active', m === 'auto');
    document.getElementById('interactive-btn').classList.toggle('active', m === 'interactive');
    const fb = document.getElementById('feedback-buttons');
    if (fb) fb.style.display = m === 'interactive' ? 'flex' : 'none';
  }

  /* ---------- 开始求解 ---------- */
  function onStart() {
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } // 终止未结束的自动播放
    N = parseInt(document.getElementById('n-input').value, 10);
    if (isNaN(N) || N < 3) { alert('请输入不小于 3 的球数'); return; }
    k = Algo.minWeighings(N);
    const maxSigs = Algo.buildSignatures(k);
    signatures = Algo.selectBalancedSubset(maxSigs, N);
    weighings = Algo.getWeighings(signatures);
    currentStep = 0;
    outcomes = new Array(k).fill(null);

    renderBalls();
    renderSteps();
    showStep(0);
    setResult(`共 ${N} 个球，最少需要 ${k} 次称量`);
    setTilt('neutral');

    if (mode === 'auto') {
      fakeBall = Math.floor(Math.random() * N);
      fakeHeavy = Math.random() < 0.5;
      autoTimer = setTimeout(autoPlay, 600);
    } else {
      setResult('请在心中选定一个假球及轻重，然后按步骤逐步反馈称量结果');
      showFeedback();
    }
  }

  /* ---------- 自动播放 ---------- */
  function autoPlay() {
    if (currentStep >= k) { finish(); return; }
    const w = weighings[currentStep];
    // 模拟真实称量结果
    const ballSig = signatures[fakeBall][currentStep];
    let outcome;
    if (ballSig === 0) outcome = 0;
    else outcome = fakeHeavy ? ballSig : -ballSig;
    showStep(currentStep);          // 1. 高亮当前将要进行的步骤并分组着色
    setTilt('neutral');
    autoTimer = setTimeout(() => {
      setTilt(outcome === 1 ? 'left' : outcome === -1 ? 'right' : 'neutral');
      recordOutcome(currentStep, outcome); // 2. 天平倾斜后写入该步骤结果
      currentStep++;
      autoTimer = setTimeout(autoPlay, 1400);
    }, 700);
  }

  /* ---------- 互动模式反馈 ---------- */
  function onFeedback(outcome) {
    if (mode !== 'interactive' || currentStep >= k) return;
    showStep(currentStep);
    recordOutcome(currentStep, outcome);
    setTilt(outcome === 1 ? 'left' : outcome === -1 ? 'right' : 'neutral');
    currentStep++;
    if (currentStep < k) showStep(currentStep); // 高亮"当前将要进行"的下一步
    showFeedback();
    if (currentStep >= k) { finish(); }
  }

  /* ---------- 返回上一步（互动模式） ---------- */
  function onBack() {
    if (mode !== 'interactive' || currentStep <= 0) return;
    currentStep--;
    showStep(currentStep);
    refreshStepsState();
    setTilt('neutral');
    setResult(`已返回到第 ${currentStep + 1} 次称量，请重新选择本次称量结果`);
    showFeedback();
  }

  function showFeedback() {
    document.getElementById('feedback-buttons').style.display = 'flex';
    document.getElementById('feedback-label').textContent =
      `第 ${currentStep + 1} 次称量结果：`;
    document.getElementById('feedback-back').disabled = currentStep <= 0;
  }

  /* ---------- 渲染球 ---------- */
  function renderBalls() {
    const container = document.getElementById('balls-container');
    container.innerHTML = '';
    for (let i = 0; i < N; i++) {
      const ball = document.createElement('div');
      ball.className = 'ball';
      ball.id = `ball-${i}`;
      ball.textContent = i + 1;
      container.appendChild(ball);
    }
  }

  /* ---------- 渲染步骤面板 ---------- */
  function renderSteps() {
    const panel = document.getElementById('steps-panel');
    panel.innerHTML = '';
    for (let j = 0; j < k; j++) {
      const w = weighings[j];
      const item = document.createElement('div');
      item.className = 'step-item';
      item.id = `step-${j}`;
      item.innerHTML = `
        <div class="step-title">第 ${j + 1} 次称量</div>
        <div class="step-detail">
          <span class="pan-left">左：${w.left.map(i => i + 1).join(',') || '—'}</span>
          <span class="pan-right">右：${w.right.map(i => i + 1).join(',') || '—'}</span>
          <span class="pan-off">不上：${w.off.map(i => i + 1).join(',') || '—'}</span>
        </div>
        <div class="step-outcome" id="outcome-${j}">—</div>
      `;
      panel.appendChild(item);
    }
  }

  // 高亮"当前将要进行"的步骤 j，并按该步分组给球着色
  function showStep(j) {
    for (let i = 0; i < N; i++) {
      const el = document.getElementById(`ball-${i}`);
      el.className = 'ball';
    }
    const w = weighings[j];
    w.left.forEach(i => document.getElementById(`ball-${i}`).classList.add('ball-left'));
    w.right.forEach(i => document.getElementById(`ball-${i}`).classList.add('ball-right'));
    w.off.forEach(i => document.getElementById(`ball-${i}`).classList.add('ball-off'));
    refreshStepsState();
    document.getElementById('left-pan-count').textContent = w.left.length;
    document.getElementById('right-pan-count').textContent = w.right.length;
  }

  // 依据 outcomes 数组统一刷新步骤区状态：
  //   step-done（已执行）< currentStep = step-active（将要进行）< 未开始
  function refreshStepsState() {
    for (let t = 0; t < k; t++) {
      const el = document.getElementById(`step-${t}`);
      el.classList.remove('step-active', 'step-done');
      if (t < currentStep) el.classList.add('step-done');
      else if (t === currentStep) el.classList.add('step-active');
      const out = document.getElementById(`outcome-${t}`);
      out.textContent = outcomes[t] === null ? '—' : `结果：${OUTCOME_TEXT[outcomes[t]]}`;
    }
  }

  // 执行后写入该步骤结果并刷新步骤区
  function recordOutcome(j, outcome) {
    outcomes[j] = outcome;
    refreshStepsState();
  }

  /* ---------- 天平倾斜动画 ---------- */
  function setTilt(direction) {
    const lever = document.getElementById('lever-group');
    lever.classList.remove('tilt-left', 'tilt-right', 'tilt-neutral');
    lever.classList.add(`tilt-${direction}`);
  }

  /* ---------- 结果展示 ---------- */
  function setResult(html) {
    document.getElementById('result-area').innerHTML = html;
  }

  function finish() {
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    const result = Algo.solve(signatures, outcomes);
    if (!result) {
      setResult('无法判定，请检查反馈是否有误（可点击"上一步"修改反馈）');
      return;
    }
    // 标记假球
    for (let i = 0; i < N; i++) {
      const el = document.getElementById(`ball-${i}`);
      el.classList.remove('ball-left', 'ball-right', 'ball-off');
    }
    document.getElementById(`ball-${result.ball}`).classList.add('ball-fake');
    setResult(`假球是 <b>${result.ball + 1}</b> 号，偏${result.isHeavy ? '重' : '轻'}！`);
    setTilt('neutral');
    document.getElementById('feedback-buttons').style.display = 'none';
  }

  return { init };
})();
