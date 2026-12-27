/**
 * 普通求解页。history 只含已公布结果，所有推理和矩阵均由它重算。
 * 自动模式的隐藏答案仅用于生成下一次反馈。
 */
const UI = (function () {
  'use strict';
  const algo = window.BallAlgorithm;
  const el = id => document.getElementById(id);
  const names = { 1: '左重', 0: '平衡', '-1': '右重' };
  const labels = { pending: '待定', heavy: '可能偏重', light: '可能偏轻', real: '真球' };
  const sign = x => x > 0 ? '+1' : x < 0 ? '−1' : '0';
  const vector = values => '(' + values.map(sign).join(', ') + ')';

  let mode, signatures = [], weighings = [], history = [];
  let started = false, playing = false, showingResult = false;
  let fake = 0, direction = 1, timer = null;

  function init() {
    el('start-btn').addEventListener('click', () => start());
    el('auto-btn').addEventListener('click', () => changeMode('auto'));
    el('interactive-btn').addEventListener('click', () => changeMode('interactive'));
    el('fixed-case').addEventListener('change', () => {
      el('case-options').hidden = !el('fixed-case').checked;
    });
    el('n-input').addEventListener('input', () => {
      el('fake-number').max = el('n-input').value;
    });
    el('feedback-left').addEventListener('click', () => feedback(1));
    el('feedback-balance').addEventListener('click', () => feedback(0));
    el('feedback-right').addEventListener('click', () => feedback(-1));
    el('feedback-back').addEventListener('click', back);
    el('prev-btn').addEventListener('click', back);
    el('next-btn').addEventListener('click', () => {
      if (mode !== 'auto') return;
      if (!started) start();
      if (!started || history.length >= weighings.length) return;
      pause();
      reveal();
    });
    el('play-btn').addEventListener('click', () => {
      if (mode !== 'auto') return;
      if (!started) return start();
      if (history.length === weighings.length) return;
      if (playing) pause();
      else {
        playing = true;
        schedule();
      }
      renderControls();
    });
    el('replay-btn').addEventListener('click', replay);
    el('speed').addEventListener('change', () => {
      if (playing) schedule();
    });
    el('matrix-panel').addEventListener('toggle', () => {
      if (el('matrix-panel').open) renderMatrix();
    });
    changeMode('auto');
    // 首次打开预览标准十二球方案，点击开始后才抽取假球。
    if (el('n-input').value === '12') start(true);
  }

  function pause() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    playing = false;
  }

  function changeMode(next) {
    if (mode === next) return;
    pause();
    mode = next;
    signatures = [];
    weighings = [];
    history = [];
    started = showingResult = false;
    el('auto-btn').classList.toggle('active', mode === 'auto');
    el('interactive-btn').classList.toggle('active', mode === 'interactive');
    el('auto-settings').hidden = mode !== 'auto';
    el('interactive-guide').hidden = mode !== 'interactive';
    el('case-options').hidden = !el('fixed-case').checked;
    buildBoard();
    render();
  }

  function start(preview = false) {
    const input = el('n-input');
    const n = Number(input.value);
    if (!/^\d+$/.test(input.value) || n < Number(input.min) || n > Number(input.max)) {
      alert(`请用数字输入 ${input.min}～${input.max} 之间的整数球数`);
      return;
    }
    const specified = !preview && mode === 'auto' && el('fixed-case').checked;
    const number = el('fake-number').value;
    if (specified && (!/^\d+$/.test(number) || Number(number) < 1 || Number(number) > n)) {
      alert(`假球编号必须是 1～${n} 之间的整数`);
      return;
    }
    if (signatures.length !== n) {
      try {
        const next = algo.selectBalancedSubset(algo.buildSignatures(algo.minWeighings(n)), n);
        weighings = algo.getWeighings(next);
        signatures = next;
      } catch (error) {
        console.error(error);
        alert('未能生成平衡称量方案，请更换球数后重试。');
        return;
      }
    }
    if (!preview && mode === 'auto') {
      fake = specified ? Number(number) - 1 : Math.floor(Math.random() * n);
      direction = specified ? (el('fake-weight').value === 'light' ? -1 : 1) : (Math.random() < 0.5 ? 1 : -1);
    }
    started = !preview;
    buildBoard();
    resetProgress();
  }

  function resetProgress() {
    pause();
    history = [];
    showingResult = false;
    playing = started && mode === 'auto';
    el('steps-panel').scrollTop = el('balls-container').scrollTop = el('table-scroll').scrollTop = 0;
    render();
    if (playing) schedule();
  }

  function replay() {
    if (started && mode === 'auto') resetProgress();
  }

  // 分组与结果分阶段展示，切换倍速只重排当前阶段的计时器。
  function schedule() {
    if (timer !== null) clearTimeout(timer);
    const speed = Number(el('speed').value) || 1;
    timer = setTimeout(() => {
      timer = null;
      if (!playing) return;
      if (showingResult) {
        showingResult = false;
        render();
        schedule();
      } else reveal();
    }, (showingResult ? 2100 : 1250) / speed);
  }

  function reveal() {
    history.push(direction * signatures[fake][history.length]);
    showingResult = true;
    if (history.length === weighings.length) pause();
    render();
    if (playing) schedule();
  }

  function feedback(value) {
    if (!started || mode !== 'interactive' || history.length >= weighings.length) return;
    pause();
    history.push(value);
    showingResult = true;
    render();
    if (history.length < weighings.length) {
      timer = setTimeout(() => {
        timer = null;
        showingResult = false;
        render();
      }, 950);
    }
  }

  function back() {
    if (!history.length) return;
    pause();
    history.pop();
    showingResult = mode === 'auto' && history.length > 0;
    render();
  }

  function buildBoard() {
    const pool = el('balls-container'), panel = el('steps-panel');
    pool.innerHTML = panel.innerHTML = '';
    signatures.forEach((sig, i) => {
      const ball = document.createElement('div');
      ball.id = `ball-${i}`;
      ball.textContent = i + 1;
      pool.appendChild(ball);
    });
    const list = group => group.map(i => i + 1).join('、') || '—';
    weighings.forEach((w, i) => {
      const item = document.createElement('div');
      item.id = `step-${i}`;
      item.className = 'step-item';
      item.innerHTML = `
        <span class="step-outcome" id="outcome-${i}">—</span>
        <div class="step-title">第 ${i + 1} 次称量</div>
        <div class="step-detail">
          <span class="pan-left">左盘　${list(w.left)}</span>
          <span class="pan-right">右盘　${list(w.right)}</span>
          <span class="pan-off">不上秤　${list(w.off)}</span>
        </div>`;
      panel.appendChild(item);
    });
  }

  function renderControls() {
    const auto = mode === 'auto', done = started && history.length === weighings.length;
    el('feedback-example').hidden = auto || started;
    el('steps-panel').hidden = !auto && !started;
    el('playback').hidden = !auto;
    el('play-btn').textContent = playing ? '暂停' : done ? '已完成' : history.length ? '继续' : '播放';
    el('play-btn').disabled = done;
    el('prev-btn').disabled = !history.length;
    el('next-btn').disabled = done;
    el('replay-btn').disabled = !started;
    el('feedback-buttons').style.display = auto ? 'none' : 'flex';
    el('feedback-back').disabled = !history.length;
    for (const id of ['feedback-left','feedback-balance','feedback-right']) {
      el(id).disabled = auto || !started || done;
    }
    el('feedback-label').textContent = !started ? '请先点击“开始求解”' :
      done ? `已完成 ${history.length} 次称量` : `第 ${history.length + 1} 次称量结果：`;
    el('stage-state').textContent = !started ? '等待开始' : done ? '称量完成' :
      auto ? (playing ? '正在播放' : '已暂停') : '互动模式';
  }

  function drawPan(side, balls) {
    el(side + '-pan-count').textContent = String(balls.length);
    // 托盘空间有限，大分组用总数表示，完整编号见步骤面板。
    const values = balls.length > 5 ? [`× ${balls.length}`] : balls.map(i => i + 1);
    const color = side === 'left' ? '#ffdc97' : '#a8dcff';
    el(side + '-load').innerHTML = values.map((number, i) => {
      const x = (i - (values.length - 1) / 2) * 29;
      const width = balls.length > 5 ? 66 : 28;
      return `<rect x="${x - width / 2}" y="83" width="${width}" height="28" rx="14" fill="${color}"/>
        <text class="load-number" x="${x}" y="102">${number}</text>`;
    }).join('');
  }

  function renderStep() {
    const j = showingResult ? history.length - 1 : history.length;
    const w = weighings[j];
    drawPan('left', w ? w.left : []);
    drawPan('right', w ? w.right : []);
    const last = history[j];
    const lever = el('lever-group');
    lever.classList.remove('tilt-left', 'tilt-right', 'tilt-neutral');
    lever.classList.add(last === 1 ? 'tilt-left' : last === -1 ? 'tilt-right' : 'tilt-neutral');
    el('stage-title').textContent = !started ? (w ? '首轮分组预览' : '天平演示') :
      `第 ${j + 1} 次称量 · ${showingResult ? names[last] : '准备称量'}`;
    el('step-count').textContent = w ? `已完成 ${history.length} / ${weighings.length} 次` : '';
    weighings.forEach((_, i) => {
      const row = el('step-' + i);
      row.classList.toggle('step-done', i < history.length);
      row.classList.toggle('step-active', i === history.length && (!showingResult || mode === 'interactive'));
      el('outcome-' + i).textContent = i < history.length ? '结果：' + names[history[i]] : '—';
    });
    const focus = mode === 'interactive' ? Math.min(history.length, weighings.length - 1) : j;
    if (w) revealRow(el('steps-panel'), el('step-' + focus));
  }

  function revealRow(container, row, inset = 0) {
    if (!container.clientHeight || container.scrollHeight <= container.clientHeight) return;
    const top = row.getBoundingClientRect().top - container.getBoundingClientRect().top;
    if (top < inset || top + row.offsetHeight > container.clientHeight) {
      container.scrollTop += top - inset;
    }
  }

  function renderCandidates({ states, counts }, answer) {
    const possible = counts[counts.length - 1];
    const n = states.length;
    const remaining = states.filter(state => state !== 'real').length;
    const conflict = possible === 0 && n > 0;
    el('candidate-count').textContent = n ? (conflict ? '反馈矛盾' : `剩余 ${remaining} / ${n} 球`) : '';
    el('remaining-count').textContent = n ? `${possible} / ${counts[0]}` : '—';
    el('remaining-bar').style.width = (n ? possible / counts[0] * 100 : 0) + '%';
    el('trace').textContent = history.length ? counts.join(' → ') : '';
    states.forEach((state, i) => {
      const ball = el('ball-' + i);
      const match = answer && i === answer.ball;
      ball.className = 'ball';
      ball.classList.add(conflict ? 'conflict' : match ? 'ball-fake' : state);
      const status = conflict ? '不符合反馈' : match ? (answer.isHeavy ? '假球偏重' : '假球偏轻') : labels[state];
      ball.title = `${i + 1} 号 · ${status}`;
    });
    if (answer) revealRow(el('balls-container'), el('ball-' + answer.ball));
  }

  function renderAnalysis(counts, answer) {
    const n = signatures.length, k = weighings.length, t = history.length;
    el('sequence').textContent = t ? '结果 ' + vector(history) : '';
    let result, reason;
    if (!n) {
      result = mode === 'interactive' ? '先在心中选定球号和轻重，不用告诉系统。' : '请设置球数并点击“开始求解”';
      reason = mode === 'interactive' ? '例如，假球偏轻时，放在左盘就选“右重”，放在右盘就选“左重”，没上秤就选“平衡”。' :
        '每个球都有偏重、偏轻两种可能。';
    } else if (!t) {
      result = `共 ${n} 个球，最少需要 ${k} 次称量`;
      reason = mode === 'auto' ? `每个球可能偏重或偏轻，初始共有 ${2*n} 种可能。每次称量后排除与结果不符的情况。` :
        '请在心中选定假球和轻重，按高亮步骤的分组反馈天平结果。';
    } else if (counts[t] === 0) {
      result = '无法判定，请点击“上一步”检查反馈';
      reason = `前 ${counts.indexOf(0)} 次结果已与所有球的轻重假设矛盾。`;
    } else {
      const last = history[t - 1];
      const rule = last === 0 ? '两盘平衡，上秤的球都是真球。' :
        `${names[last]}，只保留${last === 1 ? '左盘偏重或右盘偏轻' : '右盘偏重或左盘偏轻'}的假设。`;
      result = answer ? `假球是 <b>${answer.ball + 1}</b> 号，偏${answer.isHeavy ? '重' : '轻'}！` :
        `第 ${t} 次排除 ${counts[t - 1] - counts[t]} 种可能，还剩 ${counts[t]} 种`;
      reason = answer ? `结果${vector(history)}与 ${answer.ball + 1} 号签名${vector(signatures[answer.ball])}${answer.isHeavy ? '相同，判为偏重。' : '互为相反数，判为偏轻。'}` : rule;
    }
    el('result-area').innerHTML = result;
    el('reason').textContent = reason;
  }

  function renderMatrix(analysis = algo.analyzePrefix(signatures, history)) {
    const box = el('table-scroll');
    if (!signatures.length) {
      el('matrix-head').innerHTML = el('matrix-body').innerHTML = '';
      el('matrix-explanation').textContent = '开始求解后可查看每个球的签名。';
      return;
    }
    const { states, counts } = analysis;
    const t = history.length, conflict = counts[t] === 0;
    const active = showingResult ? t - 1 : t;
    const column = i => i === active ? ' class="current"' : '';
    const header = weighings.map((_, j) => `<th${column(j)}>第 ${j + 1} 次<br>${j < t ? names[history[j]] + ' ' + sign(history[j]) : '待称量'}</th>`).join('');
    el('matrix-head').innerHTML = `<tr><th>球号</th>${header}<th>签名</th><th>推断</th></tr>`;
    const match = counts[t] === 1 ? states.findIndex(s => s !== 'real') : -1;
    el('matrix-body').innerHTML = signatures.map((sig, i) => {
      const cells = sig.map((v, j) => `<td${column(j)}>${v === 1 ? '左盘' : v === -1 ? '右盘' : '不上秤'} ${sign(v)}</td>`).join('');
      const state = states[i];
      const status = conflict ? '矛盾' : match === i ? (state === 'heavy' ? '偏重' : '偏轻') : labels[state];
      return `<tr class="${match === i ? 'match' : state}" id="signature-${i}"><th>${i + 1} 号</th>${cells}
        <td>${vector(sig)}</td><td class="status">${status}</td></tr>`;
    }).join('');
    el('matrix-explanation').textContent = conflict ? '没有签名能解释当前结果，请撤回检查。' :
      match >= 0 ? `结果 ${vector(history)} 与 ${match + 1} 号签名的前 ${t} 项${states[match] === 'heavy' ? '相同，判为偏重。' : '互为相反数，判为偏轻。'}` :
      (t ? `已知结果 ${vector(history)}。` : '') + '依次对比已称量的各列。相同则可能偏重，符号相反则可能偏轻，两种都不匹配即可排除。';
    if (match >= 0) revealRow(box, el('signature-' + match), el('matrix-head').offsetHeight);
  }

  function render() {
    const analysis = algo.analyzePrefix(signatures, history);
    const answer = started && history.length === weighings.length ? algo.solve(signatures, history) : null;
    renderControls();
    renderStep();
    renderCandidates(analysis, answer);
    renderAnalysis(analysis.counts, answer);
    if (el('matrix-panel').open) renderMatrix(analysis);
  }

  return { init };
})();
