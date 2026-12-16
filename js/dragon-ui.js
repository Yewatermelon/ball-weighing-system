/**
 * dragon-ui.js —— 「寻找奶龙」游戏界面
 *
 * 依赖：js/dragon.js 暴露的 window.DragonGame
 * 依赖的 DOM（见 dragon.html）：
 *   #dg-mode #dg-n #dg-random-n #dg-new #dg-bound
 *   #dg-difficulty-tip #dg-bound-tip #dg-count
 *   #dg-scale #dg-pan-left #dg-pan-right #dg-left-balls #dg-right-balls #dg-outcome
 *   #dg-weigh #dg-clear #dg-guess #dg-result
 *   #dg-pool #dg-log
 *
 * 交互：
 *   - 按住球拖动到左/右托盘，或拖回球池
 *   - 在球池空白处按住滑动框选多个球，再拖动其中任一只即可整组搬运
 *   - 右键点球循环切换标记：待定 → 假球 → 真球 → 待定
 *   - 左右球数相等时可“称一次”；任何时候可用“确定奶龙”结算
 */

const DragonUI = (function () {
  'use strict';

  const Game = window.DragonGame;

  const OUTCOME_TEXT = { 1: '左重', 0: '平衡', '-1': '右重' };
  const ERROR_TEXT = {
    'not-array': '称量数据有误',
    range: '球编号超出范围',
    duplicate: '同一只球不能同时出现在两个托盘',
    empty: '左右托盘都要放球',
    unbalanced: '两边球数必须相等才能称量',
  };
  const MARK_CYCLE = ['pending', 'fake', 'real'];
  const MODE_LABELS = {
    known: '已知轻重',
    fixed: '未知轻重（固定）',
    random: '未知轻重（每轮随机）',
  };

  const state = {
    game: null,
    N: 0,
    placement: [],   // 'pool' | 'left' | 'right'
    marks: [],       // 'pending' | 'fake' | 'real'
    selection: new Set(),
    count: 0,
    busy: false,
    finished: false,
    answer: -1,
  };

  let els = {};
  let drag = null;
  let marquee = null;

  /* ---------- 初始化 ---------- */
  function init() {
    els = {
      mode: document.getElementById('dg-mode'),
      nInput: document.getElementById('dg-n'),
      randomN: document.getElementById('dg-random-n'),
      newBtn: document.getElementById('dg-new'),
      boundBtn: document.getElementById('dg-bound'),
      tip: document.getElementById('dg-difficulty-tip'),
      boundTip: document.getElementById('dg-bound-tip'),
      count: document.getElementById('dg-count'),
      scale: document.getElementById('dg-scale'),
      panLeft: document.getElementById('dg-pan-left'),
      panRight: document.getElementById('dg-pan-right'),
      leftBalls: document.getElementById('dg-left-balls'),
      rightBalls: document.getElementById('dg-right-balls'),
      pool: document.getElementById('dg-pool'),
      outcome: document.getElementById('dg-outcome'),
      result: document.getElementById('dg-result'),
      weighBtn: document.getElementById('dg-weigh'),
      clearBtn: document.getElementById('dg-clear'),
      guessBtn: document.getElementById('dg-guess'),
      log: document.getElementById('dg-log'),
    };

    els.newBtn.addEventListener('click', newGame);
    els.boundBtn.addEventListener('click', showTheoryBound);
    els.weighBtn.addEventListener('click', doWeigh);
    els.clearBtn.addEventListener('click', clearPans);
    els.guessBtn.addEventListener('click', doGuess);
    els.mode.addEventListener('change', updateTip);
    els.pool.addEventListener('pointerdown', onPoolPointerDown);

    newGame();
  }

  /* ---------- 开局 ---------- */
  function newGame() {
    let n = parseInt(els.nInput.value, 10);
    if (els.randomN.checked) n = 6 + Math.floor(Math.random() * 15); // 6..20
    if (!Number.isInteger(n) || n < 3) return hint('球数至少为 3');
    n = Math.min(n, 40);

    const mode = els.mode.value;
    state.game = Game.createGame(n, { mode });
    state.N = n;
    state.placement = new Array(n).fill('pool');
    state.marks = new Array(n).fill('pending');
    state.selection.clear();
    state.count = 0;
    state.busy = false;
    state.finished = false;
    state.answer = -1;

    els.log.innerHTML = '<p class="dg-empty">还没有称量记录</p>';
    els.boundTip.textContent = '';
    els.result.className = 'dg-result';
    els.result.innerHTML = '';
    els.outcome.textContent = '把球拖到左右托盘，两边球数相等后点击“称一次”';
    setTilt(0);
    updateTip();
    render();
  }

  function updateTip() {
    const g = state.game;
    const mode = g ? g.mode : els.mode.value;
    let text;
    if (mode === 'known') {
      text = g
        ? `已知轻重：奶龙比真球${g.heavy ? '重' : '轻'}`
        : '已知轻重：开局会告诉你奶龙偏重还是偏轻';
    } else if (mode === 'fixed') {
      text = '未知轻重：奶龙偏重或偏轻，但一局内保持不变';
    } else {
      text = '未知轻重：每次称量前轻重都会重新随机——倾斜方向不可信，只有“是否平衡”携带信息';
    }
    if (g && els.mode.value !== g.mode) text += '（当前局难度未变，点“开始新一局”后生效）';
    els.tip.textContent = text;
  }

  /** 显示当前难度、当前球数下的理论最少称量次数（不影响本局进程） */
  function showTheoryBound() {
    const g = state.game;
    if (!g) return hint('请先开始新一局');
    const k = Game.minWeighingsByMode(g.mode, g.N);
    const label = MODE_LABELS[g.mode] || g.mode;
    els.boundTip.textContent = k === null
      ? `${label} · ${g.N} 球：该配置无解（2 球无法判定）`
      : `${label} · ${g.N} 球：理论最少 ${k} 次称量`;
  }

  /* ---------- 渲染 ---------- */
  function render() {
    renderChips(els.pool, 'pool');
    renderChips(els.leftBalls, 'left');
    renderChips(els.rightBalls, 'right');
    els.count.textContent = state.count;
    els.weighBtn.disabled = state.busy || state.finished || !canWeigh();
    els.clearBtn.disabled = state.busy || state.finished;
    els.guessBtn.disabled = !state.game || state.finished;
  }

  function renderChips(container, where) {
    container.innerHTML = '';
    let any = false;
    for (let i = 0; i < state.N; i++) {
      if (state.placement[i] !== where) continue;
      any = true;
      container.appendChild(makeChip(i));
    }
    if (!any && where !== 'pool') {
      const tip = document.createElement('span');
      tip.className = 'dg-pan-empty';
      tip.textContent = '拖球到这里';
      container.appendChild(tip);
    }
  }

  function makeChip(i) {
    const el = document.createElement('div');
    el.className = 'ball dg-chip';
    el.dataset.index = String(i);
    el.textContent = String(i + 1);
    const mark = state.marks[i];
    if (mark === 'fake') el.classList.add('mark-fake');
    else if (mark === 'real') el.classList.add('mark-real');
    if (state.selection.has(i)) el.classList.add('selected');
    if (state.answer === i) el.classList.add('dg-answer');
    el.addEventListener('pointerdown', (e) => onChipPointerDown(e, i));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  }

  function ballsIn(where) {
    const res = [];
    for (let i = 0; i < state.N; i++) if (state.placement[i] === where) res.push(i);
    return res;
  }

  function canWeigh() {
    const l = ballsIn('left').length;
    const r = ballsIn('right').length;
    return l > 0 && l === r;
  }

  /* ---------- 右键标记 ---------- */
  function cycleMark(i) {
    if (state.busy || state.finished) return;
    const next = MARK_CYCLE[(MARK_CYCLE.indexOf(state.marks[i]) + 1) % MARK_CYCLE.length];
    state.marks[i] = next;
    if (next === 'fake') {
      // 一局只认一只“假球”，避免结算歧义
      for (let k = 0; k < state.N; k++) {
        if (k !== i && state.marks[k] === 'fake') state.marks[k] = 'pending';
      }
    }
    render();
  }

  /* ---------- 拖拽 ---------- */
  function onChipPointerDown(e, i) {
    // 右键：循环切换标记（比 contextmenu 更可靠，每次右键只切换一次）
    if (e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
      cycleMark(i);
      return;
    }
    if (e.button !== 0 || state.busy || state.finished) return;
    e.preventDefault();
    e.stopPropagation();
    if (!state.selection.has(i)) {
      state.selection.clear();
      state.selection.add(i);
      render();
    }
    drag = {
      balls: Array.from(state.selection),
      sx: e.clientX,
      sy: e.clientY,
      moved: false,
      ghost: null,
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
  }

  function onDragMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (!drag.moved) {
      if (Math.sqrt(dx * dx + dy * dy) < 5) return;
      drag.moved = true;
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'dg-ghost';
      drag.ghost.textContent = drag.balls.length > 1
        ? `${drag.balls.length} 只`
        : String(drag.balls[0] + 1);
      document.body.appendChild(drag.ghost);
    }
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
    highlightDropZone(zoneAt(e.clientX, e.clientY));
  }

  function onDragUp(e) {
    if (!drag) return;
    const moved = drag.moved;
    const balls = drag.balls;
    cleanupDrag();
    highlightDropZone(null);
    if (!moved) return; // 只是点选
    const target = zoneAt(e.clientX, e.clientY);
    if (!target) return;
    balls.forEach((b) => { state.placement[b] = target; });
    state.selection.clear();
    render();
  }

  function cleanupDrag() {
    if (drag && drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
    drag = null;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
  }

  function zoneAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const pan = el.closest('[data-pan]');
    if (pan) return pan.dataset.pan;
    if (el.closest('#dg-pool')) return 'pool';
    return null;
  }

  function highlightDropZone(target) {
    [els.panLeft, els.panRight].forEach((pan) => {
      pan.classList.toggle('dg-drop', target === pan.dataset.pan);
    });
    els.pool.classList.toggle('dg-drop', target === 'pool');
  }

  /* ---------- 框选 ---------- */
  function onPoolPointerDown(e) {
    if (e.button !== 0 || state.busy || state.finished) return;
    if (e.target !== els.pool) return; // 仅从空白处起手
    e.preventDefault();

    const pr = els.pool.getBoundingClientRect();
    state.selection.clear();
    render(); // 清掉旧的选中态

    const box = document.createElement('div');
    box.className = 'dg-marquee';
    els.pool.appendChild(box);
    marquee = { el: box, pr, x0: e.clientX, y0: e.clientY };

    window.addEventListener('pointermove', onMarqueeMove);
    window.addEventListener('pointerup', onMarqueeUp);
  }

  function onMarqueeMove(e) {
    if (!marquee) return;
    const x1 = Math.min(marquee.x0, e.clientX);
    const x2 = Math.max(marquee.x0, e.clientX);
    const y1 = Math.min(marquee.y0, e.clientY);
    const y2 = Math.max(marquee.y0, e.clientY);
    const pr = marquee.pr;
    marquee.el.style.left = (x1 - pr.left) + 'px';
    marquee.el.style.top = (y1 - pr.top) + 'px';
    marquee.el.style.width = (x2 - x1) + 'px';
    marquee.el.style.height = (y2 - y1) + 'px';

    els.pool.querySelectorAll('.dg-chip').forEach((chip) => {
      const r = chip.getBoundingClientRect();
      const hit = !(r.right < x1 || r.left > x2 || r.bottom < y1 || r.top > y2);
      chip.classList.toggle('selected', hit);
      const idx = Number(chip.dataset.index);
      if (hit) state.selection.add(idx);
      else state.selection.delete(idx);
    });
  }

  function onMarqueeUp() {
    if (!marquee) return;
    if (marquee.el.parentNode) marquee.el.parentNode.removeChild(marquee.el);
    marquee = null;
    window.removeEventListener('pointermove', onMarqueeMove);
    window.removeEventListener('pointerup', onMarqueeUp);
  }

  /* ---------- 称量 ---------- */
  function doWeigh() {
    if (!state.game || state.busy || state.finished) return;
    const left = ballsIn('left');
    const right = ballsIn('right');
    if (left.length === 0 || right.length === 0) return hint('左右托盘都要放球');
    if (left.length !== right.length) return hint('两边球数必须相等才能称量');

    const res = Game.weigh(state.game, left, right);
    if (!res.ok) return hint(ERROR_TEXT[res.error] || '这次称量无效');

    state.busy = true;
    state.count = state.game.history.length;
    els.outcome.textContent = '称量中…';
    setTilt(res.outcome);
    addLog(left, right, res.outcome);
    render();

    setTimeout(() => {
      left.concat(right).forEach((b) => { state.placement[b] = 'pool'; });
      state.busy = false;
      setTilt(0);
      els.outcome.textContent = `第 ${state.count} 次：${OUTCOME_TEXT[res.outcome]}`;
      render();
    }, 900);
  }

  function clearPans() {
    if (state.busy || state.finished) return;
    state.placement.fill('pool');
    state.selection.clear();
    render();
  }

  function addLog(left, right, outcome) {
    const empty = els.log.querySelector('.dg-empty');
    if (empty) els.log.innerHTML = '';
    const item = document.createElement('div');
    item.className = 'dg-log-item';
    item.innerHTML =
      `<span>第 ${state.count} 次</span>` +
      `<span class="pan-left">左：${left.map((i) => i + 1).join(',') || '—'}</span>` +
      `<span class="pan-right">右：${right.map((i) => i + 1).join(',') || '—'}</span>` +
      `<b>${OUTCOME_TEXT[outcome]}</b>`;
    els.log.appendChild(item);
  }

  /* ---------- 结算 ---------- */
  function doGuess() {
    if (!state.game || state.finished) return;
    const marked = [];
    for (let i = 0; i < state.N; i++) if (state.marks[i] === 'fake') marked.push(i);
    if (marked.length !== 1) {
      return hint('先用右键把一只球标记为“假球”，再点“确定奶龙”');
    }

    const res = Game.settle(state.game, marked[0]);
    if (res.error) return hint('猜测有误');

    state.finished = true;
    state.busy = false;
    state.answer = res.fake;
    state.selection.clear();

    const real = res.fake + 1;
    if (res.correct) {
      els.result.className = 'dg-result win';
      els.result.innerHTML =
        `找到了！第 <b>${real}</b> 号就是奶龙，用时 ${state.count} 次称量。`;
      els.outcome.textContent = '奶龙被抓到了，点击“开始新一局”再来一次';
    } else {
      const weight = state.game.mode === 'random'
        ? '该难度下轻重每轮随机，无法判定轻重'
        : `奶龙${res.heavy ? '偏重' : '偏轻'}`;
      els.result.className = 'dg-result lose';
      els.result.innerHTML =
        `猜错了，第 ${marked[0] + 1} 号不是奶龙。真正的奶龙是第 <b>${real}</b> 号（${weight}）。`;
      els.outcome.textContent = '点击“开始新一局”再来一次';
    }
    render();
  }

  /* ---------- 天平倾斜 ---------- */
  function setTilt(outcome) {
    els.scale.classList.remove('tilt-left', 'tilt-right');
    if (outcome === 1) els.scale.classList.add('tilt-left');
    else if (outcome === -1) els.scale.classList.add('tilt-right');
  }

  function hint(msg) {
    els.outcome.textContent = msg;
  }

  return { init };
})();

if (typeof window !== 'undefined') {
  window.DragonUI = DragonUI;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => DragonUI.init());
  } else {
    DragonUI.init();
  }
}
