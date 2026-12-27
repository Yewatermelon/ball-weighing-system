'use strict';

/**
 * room.js —— 竞速「寻找奶龙」房间与对局纯逻辑
 *
 * 不依赖网络、不依赖 DOM，可直接单测：node tests/room.test.js
 * 由 server/server.js 负责 HTTP/SSE 外壳。
 *
 * 【本轮竞速规则】（以需求确认版为准）
 *   1. 全房共享同一只隐藏奶龙（fake），一局内不变。
 *   2. 每个玩家各自称量、各自保存称量记录，互相看不到别人秤了什么。
 *   3. 玩家猜错：只告诉本人“错误”并扣 1 次失败机会，绝不透露答案；
 *      猜错不会重置奶龙（奶龙是全房共享的，重置会影响到别人）。
 *   4. 失败机会耗尽：该玩家本轮失败，留在房间等待，不公布答案。
 *   5. 猜对：该玩家本轮“已找到”，原地等待其他人。
 *   6. 只有当所有玩家都结束本轮（找到 / 机会耗尽 / 时限到）后，
 *      才统一向所有人公布奶龙与轻重，并生成本轮排名。
 *   7. 结算后玩家不离开房间，房主可发起下一轮（轻重/机会/记录全部重置）。
 */

const DragonGame = require('../js/dragon.js');

/** 房间状态 */
const STATUS = {
  WAITING: 'waiting',   // 等待房主开始
  RUNNING: 'running',   // 本轮进行中
  SETTLED: 'settled',   // 本轮已结算，等待下一轮
};

/** 玩家在本轮中的状态 */
const PLAYER_STATUS = {
  IDLE: 'idle',         // 尚未开始（等待/结算阶段）
  PLAYING: 'playing',   // 正在找
  FOUND: 'found',       // 已找到（等待他人）
  OUT: 'out',           // 机会耗尽 / 超时
};

/** 可配置项取值范围 */
const LIMITS = {
  N: [3, 40],
  maxPlayers: [2, 8],
  lives: [1, 5],
  roundSeconds: [30, 3600],
};

/** 默认房间设置 */
const DEFAULT_SETTINGS = Object.freeze({
  mode: 'random',
  N: 12,
  maxPlayers: 4,
  lives: 3,
  roundSeconds: 300,
});

const MODES = ['known', 'fixed', 'random'];

/* ============================================================
 *  参数与依赖注入
 * ============================================================ */

/** 取出“当前时间”，deps.now 支持数字或函数，便于单测固定时间 */
function nowOf(deps) {
  if (!deps) return Date.now();
  if (typeof deps.now === 'function') return deps.now();
  if (typeof deps.now === 'number') return deps.now;
  return Date.now();
}

/** 取出随机源，默认 Math.random */
function rngOf(deps) {
  return deps && typeof deps.rng === 'function' ? deps.rng : Math.random;
}

/** 昵称清洗：去空白、截断 12 字，空则用兜底名 */
function sanitizeName(name, fallback) {
  const s = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 12);
  return s || fallback || '玩家';
}

/**
 * 归一化房间设置：只接受合法字段，非法值直接报错（不静默改写）
 * @param {object} patch - 待修改的设置
 * @param {object} base - 当前设置
 * @returns {{ok:boolean, settings:object, error:string|null}}
 */
function normalizeSettings(patch, base) {
  const out = Object.assign({}, base);
  const p = patch || {};

  if (p.mode !== undefined) {
    if (MODES.indexOf(p.mode) === -1) return { ok: false, settings: out, error: 'mode' };
    out.mode = p.mode;
  }

  for (const key of ['N', 'maxPlayers', 'lives', 'roundSeconds']) {
    if (p[key] === undefined) continue;
    const n = Number(p[key]);
    const range = LIMITS[key];
    if (!Number.isInteger(n) || n < range[0] || n > range[1]) {
      return { ok: false, settings: out, error: key };
    }
    out[key] = n;
  }

  return { ok: true, settings: out, error: null };
}

/* ============================================================
 *  房间与玩家
 * ============================================================ */

function makePlayer(id, name) {
  return {
    id,
    name: sanitizeName(name),
    lives: 0,
    status: PLAYER_STATUS.IDLE,
    history: [],       // 本人的称量记录，仅本人可见
    weighCount: 0,
    guess: null,       // 最近一次猜测的球序号
    finishedAt: 0,     // 本轮结束时刻（相对开局毫秒），用于排名
    timedOut: false,
  };
}

/**
 * 创建房间（房主自动入座）
 * @param {{id:string, hostId:string, hostName:string, settings?:object, now?:number}} opts
 */
function createRoom(opts) {
  const o = opts || {};
  if (!o.id) throw new Error('房间号不能为空');
  if (!o.hostId) throw new Error('房主 ID 不能为空');

  const norm = normalizeSettings(o.settings || {}, DEFAULT_SETTINGS);
  if (!norm.ok) throw new RangeError('房间设置无效：' + norm.error);

  const host = makePlayer(o.hostId, o.hostName);
  return {
    id: String(o.id),
    hostId: host.id,
    status: STATUS.WAITING,
    round: 0,
    settings: norm.settings,
    players: [host],
    game: null,        // 本轮的设置快照和隐藏答案
    startedAt: 0,
    deadline: 0,
    settledAt: 0,
    createdAt: o.now == null ? Date.now() : o.now,
  };
}

function findPlayer(room, playerId) {
  for (const p of room.players) if (p.id === playerId) return p;
  return null;
}

function isHost(room, playerId) {
  return room.hostId === playerId;
}

/** 加入房间：仅在非进行中（等待/结算）允许；人数达到上限则失败 */
function joinRoom(room, playerId, name) {
  if (!room) return { ok: false, error: 'no-room' };
  const exists = findPlayer(room, playerId);
  if (exists) return { ok: true, player: exists };
  if (room.status === STATUS.RUNNING) return { ok: false, error: 'running' };
  if (room.players.length >= room.settings.maxPlayers) return { ok: false, error: 'full' };

  const p = makePlayer(playerId, name);
  room.players.push(p);
  return { ok: true, player: p };
}

/**
 * 离开房间：移除玩家；房主离开则转移房主；人数清零则房间关闭
 * @returns {{ok:boolean, error?:string, closed?:boolean, hostChanged?:boolean, settled?:boolean}}
 */
function leaveRoom(room, playerId, deps) {
  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return { ok: false, error: 'not-in-room' };
  // 离开即视为放弃本轮：移除后若剩下的人全部结束，maybeSettle 会自然结算
  room.players.splice(idx, 1);

  let hostChanged = false;
  if (room.hostId === playerId) {
    room.hostId = room.players.length ? room.players[0].id : null;
    hostChanged = true;
  }

  const closed = room.players.length === 0;
  let settled = false;
  if (!closed && room.status === STATUS.RUNNING) settled = maybeSettle(room, nowOf(deps));

  return { ok: true, closed, hostChanged, settled };
}

/** 房主可在等待或结算时配置下一轮，进行中的对局锁定设置。 */
function setSettings(room, playerId, patch) {
  if (!isHost(room, playerId)) return { ok: false, error: 'not-host' };
  if (room.status === STATUS.RUNNING) return { ok: false, error: 'already-started' };

  const norm = normalizeSettings(patch, room.settings);
  if (!norm.ok) return { ok: false, error: norm.error };
  if (room.players.length > norm.settings.maxPlayers) {
    return { ok: false, error: 'too-many-players' };
  }
  room.settings = norm.settings;
  return { ok: true, settings: room.settings };
}

/**
 * 房主开始本轮：重抽共享奶龙，重置所有玩家的机会与记录
 * 需要至少 2 名玩家（竞速对战）
 */
function startRound(room, playerId, deps) {
  if (!isHost(room, playerId)) return { ok: false, error: 'not-host' };
  if (room.status === STATUS.RUNNING) return { ok: false, error: 'running' };
  if (room.players.length < 2) return { ok: false, error: 'need-players' };

  const now = nowOf(deps);
  const game = DragonGame.createGame(room.settings.N, {
    mode: room.settings.mode,
    rng: rngOf(deps),
  });

  room.round += 1;
  room.game = {
    N: game.N, mode: game.mode, fake: game.fake, heavy: game.heavy,
    settings: { ...room.settings },
  };
  room.startedAt = now;
  room.deadline = now + room.settings.roundSeconds * 1000;
  room.settledAt = 0;
  room.status = STATUS.RUNNING;

  for (const p of room.players) {
    p.lives = room.settings.lives;
    p.status = PLAYER_STATUS.PLAYING;
    p.history = [];
    p.weighCount = 0;
    p.guess = null;
    p.finishedAt = 0;
    p.timedOut = false;
  }
  return { ok: true, round: room.round };
}

/* ============================================================
 *  对局内操作
 * ============================================================ */

/**
 * 玩家称量一次。复用 dragon.js 内核，但只把 outcome 回给该玩家。
 * 记录里刻意剔除 heavy：random 难度下轻重每轮重抽，若暴露 heavy，
 * 倾斜方向就会变成“假球在哪一盘”的线索，破坏该难度设计。
 */
function weigh(room, playerId, left, right, deps) {
  if (room.status !== STATUS.RUNNING) return { ok: false, error: 'not-running' };
  const p = findPlayer(room, playerId);
  if (!p) return { ok: false, error: 'not-in-room' };
  if (p.status !== PLAYER_STATUS.PLAYING) return { ok: false, error: 'not-playing' };

  const view = {
    N: room.game.N,
    mode: room.game.mode,
    fake: room.game.fake,
    heavy: room.game.heavy,
    history: p.history,
  };
  const res = DragonGame.weigh(view, left, right, rngOf(deps));
  if (!res.ok) return res;

  const last = p.history[p.history.length - 1];
  p.history[p.history.length - 1] = {
    left: last.left.slice(),
    right: last.right.slice(),
    outcome: last.outcome,
  };
  p.weighCount = p.history.length;
  return { ok: true, outcome: res.outcome, count: p.weighCount };
}

/**
 * 玩家报出奶龙序号
 *   猜对 → 本人标记 found，返回本人可见的答案
 *   猜错 → 扣 1 次机会；耗尽则 out。响应绝不包含答案。
 * 每次猜测后检查是否全员结束，若是则结算并公布答案。
 */
function guess(room, playerId, ball, deps) {
  if (room.status !== STATUS.RUNNING) return { ok: false, error: 'not-running' };
  const p = findPlayer(room, playerId);
  if (!p) return { ok: false, error: 'not-in-room' };
  if (p.status !== PLAYER_STATUS.PLAYING) return { ok: false, error: 'not-playing' };
  if (!Number.isInteger(ball) || ball < 0 || ball >= room.game.N) {
    return { ok: false, error: 'range' };
  }

  const now = nowOf(deps);
  p.guess = ball;

  if (ball === room.game.fake) {
    p.status = PLAYER_STATUS.FOUND;
    p.finishedAt = Math.max(0, now - room.startedAt);
    const settled = maybeSettle(room, now);
    return {
      ok: true,
      correct: true,
      ball,
      // 只是把玩家自己说的球号回显，不额外泄露信息
      heavy: room.game.mode === 'random' ? null : room.game.heavy,
      settled,
    };
  }

  p.lives -= 1;
  if (p.lives <= 0) {
    p.lives = 0;
    p.status = PLAYER_STATUS.OUT;
    p.finishedAt = Math.max(0, now - room.startedAt);
  }
  const settled = maybeSettle(room, now);
  return {
    ok: true,
    correct: false,
    livesLeft: p.lives,
    out: p.status === PLAYER_STATUS.OUT,
    settled,
  };
}

/** 若已无人处于 playing，则结算本轮 */
function maybeSettle(room, now) {
  if (room.status !== STATUS.RUNNING) return false;
  if (room.players.some((p) => p.status === PLAYER_STATUS.PLAYING)) return false;
  room.status = STATUS.SETTLED;
  room.settledAt = now;
  return true;
}

/** 超时检查：时限到则仍在找的玩家判负，并结算 */
function tick(room, deps) {
  if (room.status !== STATUS.RUNNING) return false;
  const now = nowOf(deps);
  if (now < room.deadline) return false;
  for (const p of room.players) {
    if (p.status === PLAYER_STATUS.PLAYING) {
      p.status = PLAYER_STATUS.OUT;
      p.timedOut = true;
      p.finishedAt = Math.max(0, now - room.startedAt);
    }
  }
  room.status = STATUS.SETTLED;
  room.settledAt = now;
  return true;
}

/* ============================================================
 *  对外快照
 * ============================================================ */

/**
 * 结算排行榜：只统计实际参加本轮的玩家（idle 是结算后加入、等待下一轮的人）。
 * 找到者按用时升序、称量次数升序排前；未找到者按坚持时长降序排后。
 * 所有人都给出名次，便于界面展示完整对局结果与竞速用时。
 */
function buildRanking(room) {
  const joined = room.players.filter((p) => p.status !== PLAYER_STATUS.IDLE);
  const found = joined
    .filter((p) => p.status === PLAYER_STATUS.FOUND)
    .sort((a, b) => a.finishedAt - b.finishedAt || a.weighCount - b.weighCount);
  const rest = joined
    .filter((p) => p.status !== PLAYER_STATUS.FOUND)
    .sort((a, b) => b.finishedAt - a.finishedAt || a.name.localeCompare(b.name));

  return found.concat(rest).map((p, i) => ({
    id: p.id,
    name: p.name,
    rank: i + 1,
    result: p.status === PLAYER_STATUS.FOUND ? 'found' : (p.timedOut ? 'timeout' : 'out'),
    found: p.status === PLAYER_STATUS.FOUND,
    timedOut: !!p.timedOut,
    lives: p.lives,
    weighCount: p.weighCount,
    timeMs: p.finishedAt,
  }));
}

/**
 * 生成给某个玩家看的房间快照。
 * 关键约束：房间处于 running 时绝不包含 fake；只有 settled 才在 result 里公布。
 */
function serializeRoom(room, viewerId, deps) {
  const now = nowOf(deps);
  const self = findPlayer(room, viewerId);
  const reveal = room.status === STATUS.SETTLED && room.game;

  return {
    id: room.id,
    hostId: room.hostId,
    status: room.status,
    round: room.round,
    settings: Object.assign({}, room.settings),
    remainingMs: room.status === STATUS.RUNNING ? Math.max(0, room.deadline - now) : 0,
    // known 难度下轻重本来就是公开信息；fixed/random 一律不下发
    knownHeavy: room.game && room.game.mode === 'known' ? room.game.heavy : null,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      isHost: p.id === room.hostId,
      isSelf: p.id === viewerId,
      status: p.status,
      lives: p.status === PLAYER_STATUS.IDLE ? null : p.lives,
      weighCount: p.weighCount,
    })),
    self: self
      ? {
          id: self.id,
          name: self.name,
          status: self.status,
          lives: self.lives,
          weighCount: self.weighCount,
          guess: self.guess,
          history: self.history.map((h) => ({
            left: h.left.slice(),
            right: h.right.slice(),
            outcome: h.outcome,
          })),
        }
      : null,
    result: reveal
      ? {
          settings: { ...room.game.settings },
          fake: room.game.fake,
          heavy: room.game.mode === 'random' ? null : room.game.heavy,
          mode: room.game.mode,
          ranking: buildRanking(room),
        }
      : null,
  };
}

module.exports = {
  STATUS,
  PLAYER_STATUS,
  LIMITS,
  DEFAULT_SETTINGS,
  MODES,
  sanitizeName,
  normalizeSettings,
  createRoom,
  findPlayer,
  isHost,
  joinRoom,
  leaveRoom,
  setSettings,
  startRound,
  weigh,
  guess,
  maybeSettle,
  tick,
  buildRanking,
  serializeRoom,
};
