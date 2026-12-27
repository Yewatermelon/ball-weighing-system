// 两种玩法使用相同的天平、球池和称量记录，分别由各自的控制器管理对局。
const GameBoard = (function () {
  'use strict';

  const board = document.querySelector('[data-board]');
  const prefix = board.dataset.board;
  const race = prefix === 'race';

  function pan(side, label) {
    return `<div class="dg-pan" id="${prefix}-pan-${side}" data-pan="${side}">
      <div class="dg-pan-balls" id="${prefix}-${side}-balls"></div>
      <div class="dg-pan-title">${label} · <span id="${prefix}-${side}-count">0</span> 球</div>
    </div>`;
  }

  board.innerHTML = `
    <div class="workspace">
      <section class="card experiment">
        <div class="stage">
          <div class="title">
            <h2>${race ? '竞速称量' : '寻找奶龙'}</h2>
            <span class="dg-counter"><span id="${prefix}-count-label">称量次数：</span><b id="${prefix}-count">0</b></span>
          </div>
          <div id="${prefix}-scale" class="dg-scale">
            <div class="dg-post"></div>
            <div class="dg-beam"></div>
            ${pan('left', '左盘')}
            ${pan('right', '右盘')}
          </div>
          <div class="dg-actions">
            <button id="${prefix}-clear">清空秤盘</button>
            <button id="${prefix}-weigh" class="weigh" disabled>称一次</button>
            <button id="${prefix}-guess">确定奶龙</button>
            ${race ? '<button id="race-demo-stop" hidden>结束演示</button>' : ''}
          </div>
        </div>
        <div class="game-status" aria-live="polite">
          <h2 id="${prefix}-outcome">把球拖到左右托盘，两边球数相等后点击“称一次”</h2>
          <p id="${race ? 'race-tip' : 'dg-difficulty-tip'}"></p>
          ${race ? '<p id="race-demo-bar" hidden></p><p id="race-self-state" hidden></p>' : '<p id="dg-bound-tip"></p>'}
          <div class="dg-result" id="${prefix}-result"></div>
        </div>
      </section>
      <div class="sidebar">
        <section class="card pool-card">
          <div class="title"><h2>球池</h2><span id="${prefix}-pool-count"></span></div>
          <div id="${prefix}-pool" class="dg-pool"></div>
          <div class="legend">
            <span>待定</span><span class="fake-key">标记为假球</span><span class="real-key">标记为真球</span><span class="selected-key">已选中</span>
          </div>
          <p class="dg-hint">拖动单球上秤，或从空白处框选后一起拖动。右键单击球可切换标记，标出假球后点“确定奶龙”。</p>
        </section>
        <section class="card log-card">
          <h2 id="${prefix}-log-title">${race ? '我的称量记录' : '称量记录'}</h2>
          <div class="dg-log" id="${prefix}-log"><p class="dg-empty">还没有称量记录</p></div>
        </section>
      </div>
    </div>`;

  function renderChips(container, where, placement, makeChip) {
    container.innerHTML = '';
    let count = 0;
    placement.forEach((place, i) => {
      if (place !== where) return;
      count++;
      container.appendChild(makeChip(i));
    });
    document.getElementById(`${prefix}-${where}-count`).textContent =
      where === 'pool' ? `剩余 ${count} / ${placement.length} 球` : count;
    if (!count && where !== 'pool') {
      const tip = document.createElement('span');
      tip.className = 'dg-pan-empty';
      tip.textContent = '拖球到这里';
      container.appendChild(tip);
    }
  }

  return { renderChips };
})();
