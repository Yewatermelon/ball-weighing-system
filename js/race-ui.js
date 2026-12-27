/**
 * race-ui.js —— 竞速寻找奶龙：大厅 / 房间 / 对局 / 结算
 *
 * 依赖：server/server.js 提供的 REST + SSE（无第三方库）
 * 复用 style.css 中的 .dg-* 游戏样式，交互与单机版保持一致：
 *   - 拖动单个球上盘
 *   - 球池空白处按住滑选多个再整组拖动
 *   - 右键循环标记“待定 → 假球 → 真球”
 *
 * 与服务器的约定：
 *   - 所有对局状态以服务端为准，客户端只提交动作，然后靠 SSE 刷新
 *   - 本轮进行中服务端绝不会下发奶龙，结算后才统一公布
 */

const RaceUI = (function () {
  'use strict';

  const OUTCOME_TEXT = { 1: '左重', 0: '平衡', '-1': '右重' };
  const MARK_CYCLE = ['pending', 'fake', 'real'];
  const MODE_TEXT = {
    known: '已知轻重',
    fixed: '未知轻重（一局内固定）',
    random: '未知轻重（每轮随机）',
  };
  const STATUS_TEXT = { waiting: '等待中', running: '进行中', settled: '已结算' };
  const PLAYER_STATUS_TEXT = {
    idle: '等待开始',
    playing: '寻找中',
    found: '已找到',
    out: '机会用尽',
  };
  const ERROR_TEXT = {
    full: '房间人数已满',
    running: '本轮已经开始，暂时无法加入',
    'no-room': '房间不存在或已关闭',
    'not-host': '只有房主可以操作',
    'already-started': '本轮已经开始，无法修改设置',
    'too-many-players': '人数上限不能小于当前人数',
    'need-players': '至少需要 2 名玩家才能开始',
    'not-in-room': '你不在该房间中',
    'not-running': '本轮尚未开始或已结束',
    'not-playing': '你已结束本轮，请等待其他玩家',
    'not-array': '称量数据有误',
    range: '球编号超出范围',
    duplicate: '同一只球不能同时出现在两边',
    empty: '两边都要放球',
    unbalanced: '两边球数必须相等',
    mode: '难度设置无效',
    N: '球数需在 3–40 之间',
    maxPlayers: '人数上限需在 2–8 之间',
    lives: '失败机会需在 1–5 之间',
    roundSeconds: '时限需在 30–3600 秒之间',
    'bad-json': '请求格式有误',
  };

  const NAME_KEY = 'dragonRaceName';
  const IDENTITY_KEY = 'dragonRaceIdentity';

  const S = {
    name: '',
    roomId: null,
    playerId: null,
    room: null,
    boardKey: null,
    N: 0,
    placement: [],
    marks: [],
    selection: new Set(),
    busy: false,
    es: null,
    timer: null,
    remain: 0,
    listTimer: null,
    demo: null,       // 结算后的最优方案演示状态
    demoTimer: null,
  };

  let els = {};
  let drag = null;
  let marquee = null;
  let toastTimer = null;
  let roomCheckTimer = null;

  /* ============================================================
   *  初始化
   * ============================================================ */
  function init() {
    els = {
      lobby: document.getElementById('race-lobby'),
      room: document.getElementById('race-room'),
      toast: document.getElementById('race-toast'),

      name: document.getElementById('race-name'),
      mode: document.getElementById('race-mode'),
      n: document.getElementById('race-n'),
      max: document.getElementById('race-max'),
      lives: document.getElementById('race-lives'),
      seconds: document.getElementById('race-seconds'),
      createBtn: document.getElementById('race-create'),
      joinId: document.getElementById('race-join-id'),
      joinBtn: document.getElementById('race-join'),
      refreshBtn: document.getElementById('race-refresh'),
      list: document.getElementById('race-list'),

      roomId: document.getElementById('race-room-id'),
      statusBadge: document.getElementById('race-room-status'),
      selfName: document.getElementById('race-self-name'),
      countdown: document.getElementById('race-countdown'),
      leaveBtn: document.getElementById('race-leave'),
      summary: document.getElementById('race-settings-summary'),
      players: document.getElementById('race-players'),

      settings: document.getElementById('race-settings'),
      setMode: document.getElementById('race-set-mode'),
      setN: document.getElementById('race-set-n'),
      setMax: document.getElementById('race-set-max'),
      setLives: document.getElementById('race-set-lives'),
      setSeconds: document.getElementById('race-set-seconds'),
      saveBtn: document.getElementById('race-set-save'),
      startBtn: document.getElementById('race-start'),
      waitTip: document.getElementById('race-wait-tip'),

      game: document.getElementById('race-game'),
      tip: document.getElementById('race-tip'),
      countLabel: document.getElementById('race-count-label'),
      count: document.getElementById('race-count'),
      demoBar: document.getElementById('race-demo-bar'),
      selfState: document.getElementById('race-self-state'),
      scale: document.getElementById('race-scale'),
      panLeft: document.getElementById('race-pan-left'),
      panRight: document.getElementById('race-pan-right'),
      leftBalls: document.getElementById('race-left-balls'),
      rightBalls: document.getElementById('race-right-balls'),
      pool: document.getElementById('race-pool'),
      outcome: document.getElementById('race-outcome'),
      result: document.getElementById('race-result'),
      weighBtn: document.getElementById('race-weigh'),
      clearBtn: document.getElementById('race-clear'),
      guessBtn: document.getElementById('race-guess'),
      log: document.getElementById('race-log'),
      logTitle: document.getElementById('race-log-title'),

      settle: document.getElementById('race-settle'),
      answer: document.getElementById('race-answer'),
      ranking: document.getElementById('race-ranking'),
      demoStart: document.getElementById('race-demo-start'),
      demoStop: document.getElementById('race-demo-stop'),
      settleTip: document.getElementById('race-settle-tip'),
    };

    try {
      const savedName = localStorage.getItem(NAME_KEY);
      if (savedName) els.name.value = savedName;
    } catch (e) { /* ignore */ }

    els.createBtn.addEventListener('click', createRoom);
    els.joinBtn.addEventListener('click', () => joinRoom(els.joinId.value.trim()));
    els.refreshBtn.addEventListener('click', loadRooms);
    els.joinId.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') joinRoom(els.joinId.value.trim());
    });
    els.leaveBtn.addEventListener('click', leaveRoom);
    els.saveBtn.addEventListener('click', saveSettings);
    els.startBtn.addEventListener('click', startRound);
    els.weighBtn.addEventListener('click', doWeigh);
    els.clearBtn.addEventListener('click', clearPans);
    els.guessBtn.addEventListener('click', doGuess);
    els.demoStart.addEventListener('click', startDemo);
    els.demoStop.addEventListener('click', () => { stopDemo(); renderAll(); });

    els.pool.addEventListener('pointerdown', onPoolPointerDown);
    window.addEventListener('resize', () => { if (S.room) renderBoard(); });

    boot();
  }

  /* ============================================================
   *  网络
   * ============================================================ */
  async function api(path, body) {
    const opts = body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const res = await fetch(path, opts);
    let data = {};
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || ('HTTP ' + res.status));
    }
    return data;
  }

  function errText(err) {
    const key = err && err.message ? err.message : String(err);
    return ERROR_TEXT[key] || key || '操作失败';
  }

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('show');
      els.toast.hidden = true;
    }, 2800);
  }

  /* ============================================================
   *  启动与身份恢复
   * ============================================================ */
  function loadIdentity() {
    try {
      const raw = sessionStorage.getItem(IDENTITY_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveIdentity() {
    try {
      sessionStorage.setItem(IDENTITY_KEY, JSON.stringify({
        roomId: S.roomId,
        playerId: S.playerId,
        name: S.name,
      }));
      localStorage.setItem(NAME_KEY, S.name);
    } catch (e) { /* ignore */ }
  }

  function clearIdentity() {
    try { sessionStorage.removeItem(IDENTITY_KEY); } catch (e) { /* ignore */ }
  }

  async function boot() {
    const saved = loadIdentity();
    if (saved && saved.roomId && saved.playerId) {
      try {
        const data = await api(`/api/rooms/${saved.roomId}?playerId=${encodeURIComponent(saved.playerId)}`);
        const state = data.state;
        if (state && state.self) {
          S.roomId = saved.roomId;
          S.playerId = saved.playerId;
          S.name = state.self.name || saved.name || '玩家';
          enterRoom(state);
          return;
        }
      } catch (e) { /* 房间已不存在，回到大厅 */ }
      clearIdentity();
    }
    showLobby();
    loadRooms();
    S.listTimer = setInterval(() => {
      if (!S.roomId) loadRooms();
    }, 4000);
  }

  function showLobby() {
    els.lobby.hidden = false;
    els.room.hidden = true;
    els.name.value = els.name.value || S.name || '';
  }

  /* ============================================================
   *  大厅
   * ============================================================ */
  function readLobbySettings() {
    return {
      mode: els.mode.value,
      N: Number(els.n.value),
      maxPlayers: Number(els.max.value),
      lives: Number(els.lives.value),
      roundSeconds: Number(els.seconds.value),
    };
  }

  async function createRoom() {
    const name = (els.name.value || '').trim() || '玩家';
    try {
      const data = await api('/api/rooms', { name, settings: readLobbySettings() });
      S.name = name;
      S.roomId = data.roomId;
      S.playerId = data.playerId;
      saveIdentity();
      enterRoom(data.state);
    } catch (e) {
      toast(errText(e));
    }
  }

  async function joinRoom(roomId) {
    if (!roomId) return toast('请输入房间号');
    if (!/^\d{6}$/.test(roomId)) return toast('房间号是 6 位数字');
    const name = (els.name.value || '').trim() || '玩家';
    try {
      const data = await api(`/api/rooms/${roomId}/join`, { name });
      S.name = name;
      S.roomId = roomId;
      S.playerId = data.playerId;
      saveIdentity();
      enterRoom(data.state);
    } catch (e) {
      toast(errText(e));
    }
  }

  async function loadRooms() {
    try {
      const data = await api('/api/rooms');
      renderRoomList(data.rooms || []);
    } catch (e) {
      els.list.innerHTML = '<p class="dg-empty">房间列表加载失败，请确认服务已启动</p>';
    }
  }

  function renderRoomList(rooms) {
    els.list.innerHTML = '';
    if (!rooms.length) {
      const p = document.createElement('p');
      p.className = 'dg-empty';
      p.textContent = '还没有房间，先创建一个吧';
      els.list.appendChild(p);
      return;
    }
    rooms.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'race-list-item';

      const info = document.createElement('div');
      info.className = 'race-list-info';
      info.innerHTML =
        `<b class="race-list-id">${r.id}</b>` +
        `<span class="race-badge ${r.status}">${STATUS_TEXT[r.status] || r.status}</span>` +
        `<span>${MODE_TEXT[r.mode] || r.mode}</span>` +
        `<span>${r.N} 球</span>` +
        `<span>${r.playerCount}/${r.maxPlayers} 人</span>` +
        `<span>机会 ${r.lives} 次</span>` +
        `<span>房主：${escapeHtml(r.hostName)}</span>`;

      const btn = document.createElement('button');
      btn.className = 'dg-secondary';
      const full = r.playerCount >= r.maxPlayers;
      btn.disabled = r.status === 'running' || full;
      btn.textContent = r.status === 'running' ? '进行中' : (full ? '已满' : '加入');
      btn.addEventListener('click', () => joinRoom(r.id));

      row.appendChild(info);
      row.appendChild(btn);
      els.list.appendChild(row);
    });
  }

  /* ============================================================
   *  进入房间 / 退出
   * ============================================================ */
  function enterRoom(state) {
    S.boardKey = null;
    showRoom();
    connect();
    applyState(state);
  }

  function showRoom() {
    els.lobby.hidden = true;
    els.room.hidden = false;
    if (S.name) els.selfName.textContent = '我：' + S.name;
  }

  function connect() {
    disconnect();
    const url = `/api/rooms/${S.roomId}/events?playerId=${encodeURIComponent(S.playerId)}`;
    const es = new EventSource(url);
    es.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.type === 'state') applyState(msg.room);
      else if (msg.type === 'closed') {
        toast('房间已关闭');
        resetToLobby();
      }
    };
    es.onerror = () => {
      // 服务端重启/房间被清理后，流会断开或返回 204。
      // 这里确认一次房间是否还存在，不存在就回大厅，避免 EventSource 反复重连。
      if (es !== S.es) return;
      scheduleRoomCheck();
    };
    S.es = es;
  }

  /** 防抖地检查房间是否已失效（仅 404 才回大厅，网络异常时继续等待重连） */
  function scheduleRoomCheck() {
    if (roomCheckTimer) return;
    roomCheckTimer = setTimeout(async () => {
      roomCheckTimer = null;
      if (!S.roomId || !S.playerId) return;
      try {
        const res = await fetch(`/api/rooms/${S.roomId}?playerId=${encodeURIComponent(S.playerId)}`);
        if (res.status === 404) {
          toast('房间已不存在，已返回大厅');
          resetToLobby();
        }
      } catch (e) {
        // 服务可能正在重启，交给 EventSource 自动重连
      }
    }, 1500);
  }

  function disconnect() {
    if (S.es) {
      S.es.close();
      S.es = null;
    }
    if (roomCheckTimer) {
      clearTimeout(roomCheckTimer);
      roomCheckTimer = null;
    }
    stopCountdown();
  }

  async function leaveRoom() {
    if (!window.confirm('确定离开房间吗？')) return;
    const roomId = S.roomId;
    const playerId = S.playerId;
    disconnect();
    try {
      await api(`/api/rooms/${roomId}/leave`, { playerId });
    } catch (e) { /* 房间可能已关闭 */ }
    resetToLobby();
  }

  function resetToLobby() {
    stopDemo();
    disconnect();
    S.room = null;
    S.roomId = null;
    S.playerId = null;
    S.boardKey = null;
    S.N = 0;
    S.placement = [];
    S.marks = [];
    S.selection.clear();
    S.busy = false;
    clearIdentity();
    els.room.hidden = true;
    els.lobby.hidden = false;
    if (!S.listTimer) S.listTimer = setInterval(() => loadRooms(), 4000);
    loadRooms();
  }

  /* ============================================================
   *  状态应用与渲染
   * ============================================================ */
  function applyState(room) {
    // 结算后可编辑下一轮，棋盘和回放始终使用刚结束的那一轮。
    const boardSettings = room.result ? room.result.settings : room.settings;
    const key = room.round + ':' + boardSettings.N;
    // 新的一轮开始：若还在看上一轮演示，先退出演示再重置棋盘
    if (key !== S.boardKey && S.demo) stopDemo();
    if (key !== S.boardKey) {
      S.boardKey = key;
      S.N = boardSettings.N;
      S.placement = new Array(S.N).fill('pool');
      S.marks = new Array(S.N).fill('pending');
      S.selection.clear();
      S.busy = false;
      els.log.innerHTML = '<p class="dg-empty">还没有称量记录</p>';
      els.outcome.textContent = '把球拖到左右托盘，两边球数相等后点击“称一次”';
      els.result.className = 'dg-result';
      els.result.innerHTML = '';
      setTilt(0);
    }
    S.room = room;
    if (room.status === 'running') startCountdown(room.remainingMs);
    else stopCountdown();
    renderAll();
  }

  function renderAll() {
    const room = S.room;
    if (!room) return;

    els.roomId.textContent = room.id;
    els.statusBadge.textContent = STATUS_TEXT[room.status] || room.status;
    els.statusBadge.className = 'race-badge ' + room.status;
    els.countdown.hidden = room.status !== 'running';
    if (S.name) els.selfName.textContent = '我：' + S.name;

    renderSummary(room);
    renderPlayers(room);
    renderSettings(room);
    renderGame(room);
    renderSettle(room);
  }

  function renderSummary(room) {
    const s = room.settings;
    els.summary.textContent =
      (room.result ? '下一轮 · ' : '') +
      `难度：${MODE_TEXT[s.mode] || s.mode} · ${s.N} 球 · 失败机会 ${s.lives} 次 · ` +
      `每轮 ${s.roundSeconds} 秒 · ${room.players.length}/${s.maxPlayers} 人`;
  }

  function renderPlayers(room) {
    els.players.innerHTML = '';
    room.players.forEach((p) => {
      const item = document.createElement('div');
      item.className = 'race-player is-' + p.status + (p.isSelf ? ' is-self' : '');

      const name = document.createElement('span');
      name.className = 'race-player-name';
      name.textContent = p.name + (p.isHost ? '（房主）' : '') + (p.isSelf ? ' · 我' : '');

      const state = document.createElement('span');
      state.className = 'race-player-state';
      state.textContent = PLAYER_STATUS_TEXT[p.status] || p.status;

      const info = document.createElement('span');
      info.className = 'race-player-info';
      if (p.status !== 'idle') {
        const max = room.result ? room.result.settings.lives : room.settings.lives;
        info.textContent = `机会 ${'♥'.repeat(p.lives)}${'♡'.repeat(Math.max(0, max - p.lives))} · 称量 ${p.weighCount} 次`;
      }

      item.appendChild(name);
      item.appendChild(state);
      item.appendChild(info);
      els.players.appendChild(item);
    });
  }

  function renderSettings(room) {
    const host = room.hostId === S.playerId;
    const editable = host && (room.status === 'waiting' || room.status === 'settled');
    els.settings.hidden = !editable;
    if (editable) {
      syncInput(els.setMode, room.settings.mode);
      syncInput(els.setN, room.settings.N);
      syncInput(els.setMax, room.settings.maxPlayers);
      syncInput(els.setLives, room.settings.lives);
      syncInput(els.setSeconds, room.settings.roundSeconds);
      els.startBtn.textContent = room.status === 'settled' ? '开始下一轮' : '开始捕龙';
      els.startBtn.disabled = room.players.length < 2;
    }

    const waiting = !host && room.status !== 'running';
    els.waitTip.hidden = !waiting;
    if (waiting) {
      els.waitTip.textContent = room.status === 'settled'
        ? '本轮已结束，等待房主开始下一轮…'
        : '等待房主开始本轮…';
    }
  }

  function renderGame(room) {
    // 演示期间锁定对局区，避免 SSE 刷新把演示摆好的球冲掉
    if (S.demo) {
      els.game.hidden = false;
      els.weighBtn.disabled = true;
      els.clearBtn.disabled = true;
      els.guessBtn.disabled = true;
      if (!drag && !marquee) renderBoard();
      return;
    }

    const running = room.status === 'running';
    els.game.hidden = !running;
    if (!running) return;

    const self = room.self;
    const playable = !!self && self.status === 'playing' && !S.busy;

    els.tip.textContent = modeTip(room);
    els.count.textContent = self ? self.weighCount : 0;

    els.selfState.hidden = !self || self.status === 'playing';
    if (self && self.status !== 'playing') {
      els.selfState.textContent = self.status === 'found'
        ? '你已找到奶龙！等待其他玩家结束本轮…'
        : '你的失败机会已用完，本轮结束，等待其他玩家…';
    }

    els.weighBtn.disabled = !playable || !canWeigh();
    els.clearBtn.disabled = !playable;
    els.guessBtn.disabled = !playable;

    if (!drag && !marquee) renderBoard();
    renderLog(self ? self.history : []);
  }

  function modeTip(room) {
    const s = room.settings;
    if (s.mode === 'known') {
      return `已知轻重：奶龙比真球${room.knownHeavy ? '重' : '轻'}`;
    }
    if (s.mode === 'fixed') {
      return '未知轻重：奶龙偏重或偏轻，本轮内保持不变';
    }
    return '未知轻重：每次称量前轻重重新随机，倾斜方向不可信，只有“是否平衡”携带信息';
  }

  /* ============================================================
   *  结算后的最少称量方案演示
   * ============================================================ */
  function startDemo() {
    const room = S.room;
    const result = room && room.result;
    if (!result) return;

    let plan;
    try {
      plan = window.BallDemo.buildPlan(
        result.settings.N,
        result.mode,
        result.fake,
        result.heavy,
        Math.random
      );
    } catch (e) {
      toast('演示方案构造失败：' + (e.message || e));
      return;
    }
    plan.fake = result.fake;

    S.demo = {
      plan,
      step: -1,
      savedPlacement: S.placement.slice(),
      savedMarks: S.marks.slice(),
      savedSelection: Array.from(S.selection),
      savedOutcome: els.outcome.textContent,
    };
    S.selection.clear();
    S.marks.fill('pending');

    els.game.hidden = false;
    els.game.classList.add('is-demo');
    els.logTitle.textContent = '演示记录';
    els.toast.hidden = true;
    els.selfState.hidden = true;
    els.demoBar.hidden = false;
    els.demoStart.hidden = true;
    els.demoStop.hidden = false;
    els.countLabel.textContent = '演示进度：';
    els.tip.textContent = '演示模式：系统按本难度的最优方案逐步称量，看完后点“结束演示”返回。';
    setTilt(0);
    nextDemoStep();
    els.game.scrollIntoView({ block: 'nearest' });
  }

  function nextDemoStep() {
    if (!S.demo) return;
    clearTimeout(S.demoTimer);
    const d = S.demo;
    const plan = d.plan;
    d.step += 1;

    if (d.step >= plan.steps.length) {
      S.placement.fill('pool');
      renderBoard();
      setTilt(0);
      els.count.textContent = `${plan.steps.length} / ${plan.steps.length}`;
      els.outcome.textContent = `演示完成：第 ${plan.fake + 1} 号就是奶龙，共 ${plan.steps.length} 次称量。`;
      els.demoBar.textContent =
        `演示完成 · ${MODE_TEXT[plan.mode] || plan.mode} · 理论上限 ${plan.bound} 次 · 本局实际 ${plan.steps.length} 次`;
      return;
    }

    const s = plan.steps[d.step];
    renderLog(plan.steps.slice(0, d.step + 1));
    S.placement.fill('pool');
    s.left.forEach((b) => { S.placement[b] = 'left'; });
    s.right.forEach((b) => { S.placement[b] = 'right'; });
    renderBoard();
    setTilt(s.outcome);
    els.count.textContent = `${d.step + 1} / ${plan.steps.length}`;
    els.outcome.textContent =
      `演示第 ${d.step + 1} 次：左 ${formatBalls(s.left)} / 右 ${formatBalls(s.right)} → ${OUTCOME_TEXT[s.outcome]}`;
    els.demoBar.textContent =
      `最优方案演示 · 第 ${d.step + 1}/${plan.steps.length} 步 · 结果：${OUTCOME_TEXT[s.outcome]}`;

    S.demoTimer = setTimeout(() => {
      if (!S.demo) return;
      setTilt(0);
      nextDemoStep();
    }, 1100);
  }

  function stopDemo() {
    clearTimeout(S.demoTimer);
    S.demoTimer = null;
    if (!S.demo) return;
    const d = S.demo;
    S.demo = null;
    S.placement = d.savedPlacement.slice();
    S.marks = d.savedMarks.slice();
    S.selection = new Set(d.savedSelection);
    setTilt(0);
    els.demoBar.hidden = true;
    els.game.classList.remove('is-demo');
    els.logTitle.textContent = '我的称量记录';
    els.demoStart.hidden = false;
    els.demoStop.hidden = true;
    els.countLabel.textContent = '称量次数：';
    els.outcome.textContent = d.savedOutcome;
  }

  function formatBalls(arr) {
    return arr.length ? arr.map((i) => i + 1).join('、') : '—';
  }

  function renderSettle(room) {
    const show = room.status === 'settled' && !!room.result;
    els.settle.hidden = !show;
    if (!show) return;

    const result = room.result;
    const weight = result.mode === 'random'
      ? '（该难度轻重每轮随机，无法判定轻重）'
      : `，奶龙${result.heavy ? '偏重' : '偏轻'}`;
    els.answer.innerHTML = `${MODE_TEXT[result.mode]} · ${result.settings.N} 球 · 奶龙是第 <b>${result.fake + 1}</b> 号${weight}`;

    els.ranking.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'race-rank-item race-rank-head';
    ['名次', '玩家', '对局结果', '称量次数', '竞速用时', '剩余机会'].forEach((text) => {
      const cell = document.createElement('span');
      cell.textContent = text;
      head.appendChild(cell);
    });
    els.ranking.appendChild(head);

    const RESULT_TEXT = { found: '已找到奶龙', out: '机会用尽', timeout: '超时未找到' };
    result.ranking.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'race-rank-item' + (r.found ? ' is-found' : '');

      const no = document.createElement('span');
      no.className = 'race-rank-no';
      no.textContent = `第 ${r.rank} 名`;

      const name = document.createElement('span');
      name.className = 'race-rank-name';
      name.textContent = r.name + (r.id === S.playerId ? '（我）' : '');

      const resultText = document.createElement('span');
      resultText.textContent = RESULT_TEXT[r.result] || (r.found ? '已找到奶龙' : '未找到');

      const weigh = document.createElement('span');
      weigh.textContent = `${r.weighCount} 次`;

      const time = document.createElement('span');
      time.textContent = `${(r.timeMs / 1000).toFixed(1)} 秒`;

      const lives = document.createElement('span');
      lives.textContent = `${r.lives} 次`;

      row.appendChild(no);
      row.appendChild(name);
      row.appendChild(resultText);
      row.appendChild(weigh);
      row.appendChild(time);
      row.appendChild(lives);
      els.ranking.appendChild(row);
    });

    els.settleTip.textContent = room.hostId === S.playerId
      ? '点击上方“开始下一轮”继续竞速'
      : '等待房主开始下一轮…';
  }

  /* ============================================================
   *  棋盘渲染与交互
   * ============================================================ */
  function ballsIn(where) {
    const res = [];
    for (let i = 0; i < S.N; i++) if (S.placement[i] === where) res.push(i);
    return res;
  }

  function canWeigh() {
    const l = ballsIn('left').length;
    const r = ballsIn('right').length;
    return l > 0 && l === r;
  }

  function renderBoard() {
    if (!S.N) return;
    renderChips(els.pool, 'pool');
    renderChips(els.leftBalls, 'left');
    renderChips(els.rightBalls, 'right');
  }

  function renderChips(container, where) {
    GameBoard.renderChips(container, where, S.placement, makeChip);
  }

  function makeChip(i) {
    const el = document.createElement('div');
    el.className = 'ball dg-chip';
    el.dataset.index = String(i);
    el.textContent = String(i + 1);

    const mark = S.marks[i];
    if (mark === 'fake') el.classList.add('mark-fake');
    else if (mark === 'real') el.classList.add('mark-real');
    if (S.selection.has(i)) el.classList.add('selected');

    const self = S.room && S.room.self;
    if (!S.demo && self && self.status === 'found' && self.guess === i) el.classList.add('dg-answer');

    el.addEventListener('pointerdown', (e) => onChipPointerDown(e, i));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  }

  function canPlay() {
    return !!S.room && S.room.status === 'running' && !!S.room.self
      && S.room.self.status === 'playing' && !S.busy;
  }

  function cycleMark(i) {
    if (!canPlay()) return;
    const next = MARK_CYCLE[(MARK_CYCLE.indexOf(S.marks[i]) + 1) % MARK_CYCLE.length];
    S.marks[i] = next;
    if (next === 'fake') {
      // 一只球最多只标一只假球，避免结算歧义
      for (let k = 0; k < S.N; k++) {
        if (k !== i && S.marks[k] === 'fake') S.marks[k] = 'pending';
      }
    }
    renderBoard();
  }

  /* --- 拖拽 --- */
  function onChipPointerDown(e, i) {
    if (e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
      cycleMark(i);
      return;
    }
    if (e.button !== 0 || !canPlay()) return;
    e.preventDefault();
    e.stopPropagation();
    if (!S.selection.has(i)) {
      S.selection.clear();
      S.selection.add(i);
      renderBoard();
    }
    drag = {
      balls: Array.from(S.selection),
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
    balls.forEach((b) => { S.placement[b] = target; });
    S.selection.clear();
    renderBoard();
    refreshGameButtons();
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
    if (el.closest('#race-pool')) return 'pool';
    return null;
  }

  function highlightDropZone(target) {
    [els.panLeft, els.panRight].forEach((pan) => {
      if (pan) pan.classList.toggle('dg-drop', target === pan.dataset.pan);
    });
    els.pool.classList.toggle('dg-drop', target === 'pool');
  }

  /* --- 框选 --- */
  function onPoolPointerDown(e) {
    if (e.button !== 0 || !canPlay()) return;
    if (e.target !== els.pool) return; // 仅从空白处起手
    e.preventDefault();

    const pr = els.pool.getBoundingClientRect();
    S.selection.clear();
    renderBoard();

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
      if (hit) S.selection.add(idx);
      else S.selection.delete(idx);
    });
  }

  function onMarqueeUp() {
    if (!marquee) return;
    if (marquee.el.parentNode) marquee.el.parentNode.removeChild(marquee.el);
    marquee = null;
    window.removeEventListener('pointermove', onMarqueeMove);
    window.removeEventListener('pointerup', onMarqueeUp);
  }

  /* ============================================================
   *  对局动作
   * ============================================================ */
  async function doWeigh() {
    if (!canPlay()) return;
    const left = ballsIn('left');
    const right = ballsIn('right');
    if (!left.length || left.length !== right.length) {
      return hint('两边球数必须相等才能称量');
    }

    S.busy = true;
    refreshGameButtons();
    try {
      const res = await api(`/api/rooms/${S.roomId}/weigh`, {
        playerId: S.playerId,
        left,
        right,
      });
      els.outcome.textContent = '称量中…';
      setTilt(res.outcome);
      setTimeout(() => {
        left.concat(right).forEach((b) => { S.placement[b] = 'pool'; });
        S.busy = false;
        setTilt(0);
        els.outcome.textContent = `第 ${res.count} 次：${OUTCOME_TEXT[res.outcome]}`;
        renderBoard();
        refreshGameButtons();
      }, 800);
    } catch (e) {
      S.busy = false;
      toast(errText(e));
      refreshGameButtons();
    }
  }

  function clearPans() {
    if (!canPlay()) return;
    S.placement.fill('pool');
    S.selection.clear();
    renderBoard();
    refreshGameButtons();
  }

  async function doGuess() {
    if (!canPlay()) return;

    let ball = -1;
    const marked = [];
    for (let i = 0; i < S.N; i++) if (S.marks[i] === 'fake') marked.push(i);
    if (marked.length === 1) ball = marked[0];
    else if (S.selection.size === 1) ball = Array.from(S.selection)[0];

    if (ball < 0) {
      return toast('请先右键把一只球标记为“假球”，或只选中一只球');
    }

    S.busy = true;
    refreshGameButtons();
    try {
      const res = await api(`/api/rooms/${S.roomId}/guess`, {
        playerId: S.playerId,
        ball,
      });
      S.busy = false;
      if (res.correct) {
        toast(`找到了！第 ${res.ball + 1} 号就是奶龙`);
      } else {
        S.marks[ball] = 'pending';
        if (res.out) toast('机会已用完，本轮失败，等待其他玩家…');
        else toast(`猜错了，还剩 ${res.livesLeft} 次失败机会`);
      }
      S.selection.clear();
      renderBoard();
      refreshGameButtons();
    } catch (e) {
      S.busy = false;
      toast(errText(e));
      refreshGameButtons();
    }
  }

  async function saveSettings() {
    const room = S.room;
    if (!room) return;
    try {
      await api(`/api/rooms/${S.roomId}/settings`, {
        playerId: S.playerId,
        settings: {
          mode: els.setMode.value,
          N: Number(els.setN.value),
          maxPlayers: Number(els.setMax.value),
          lives: Number(els.setLives.value),
          roundSeconds: Number(els.setSeconds.value),
        },
      });
      toast(room.status === 'settled' ? '下一轮设置已保存' : '设置已保存');
    } catch (e) {
      toast(errText(e));
    }
  }

  async function startRound() {
    try {
      await api(`/api/rooms/${S.roomId}/start`, { playerId: S.playerId });
      toast('本轮开始，寻找奶龙！');
    } catch (e) {
      toast(errText(e));
    }
  }

  function refreshGameButtons() {
    const playable = canPlay();
    if (els.weighBtn) els.weighBtn.disabled = !playable || !canWeigh();
    if (els.clearBtn) els.clearBtn.disabled = !playable;
    if (els.guessBtn) els.guessBtn.disabled = !playable;
  }

  function renderLog(history) {
    if (!history.length) {
      els.log.innerHTML = '<p class="dg-empty">还没有称量记录</p>';
      return;
    }
    els.log.innerHTML = '';
    history.forEach((h, i) => {
      const item = document.createElement('div');
      item.className = 'dg-log-item';
      item.innerHTML =
        `<span>第 ${i + 1} 次</span>` +
        `<span class="pan-left">左：${h.left.map((x) => x + 1).join(',') || '—'}</span>` +
        `<span class="pan-right">右：${h.right.map((x) => x + 1).join(',') || '—'}</span>` +
        `<b>${OUTCOME_TEXT[h.outcome]}</b>`;
      els.log.appendChild(item);
    });
    els.log.scrollTop = els.log.scrollHeight;
  }

  /* ============================================================
   *  杂项
   * ============================================================ */
  function setTilt(outcome) {
    els.scale.classList.remove('tilt-left', 'tilt-right');
    if (outcome === 1) els.scale.classList.add('tilt-left');
    else if (outcome === -1) els.scale.classList.add('tilt-right');
  }

  function hint(msg) {
    els.outcome.textContent = msg;
  }

  function startCountdown(ms) {
    stopCountdown();
    S.remain = ms;
    els.countdown.hidden = false;
    updateCountdown();
    S.timer = setInterval(() => {
      S.remain = Math.max(0, S.remain - 1000);
      updateCountdown();
      if (S.remain <= 0) stopCountdown();
    }, 1000);
  }

  function stopCountdown() {
    if (S.timer) {
      clearInterval(S.timer);
      S.timer = null;
    }
  }

  function updateCountdown() {
    const total = Math.max(0, Math.ceil(S.remain / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    els.countdown.textContent = `剩余 ${m}:${String(s).padStart(2, '0')}`;
  }

  function syncInput(el, value) {
    if (document.activeElement !== el) el.value = String(value);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  return { init };
})();

if (typeof window !== 'undefined') {
  window.RaceUI = RaceUI;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => RaceUI.init());
  } else {
    RaceUI.init();
  }
}
