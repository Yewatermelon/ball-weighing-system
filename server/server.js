'use strict';

/**
 * server.js —— 竞速「寻找奶龙」的本地服务
 *
 * 技术选型：仅用 Node 内置模块（http / fs / path / crypto），零依赖。
 * 职责：
 *   1. 静态托管项目根目录（index.html / dragon.html / race.html / style.css / js/*）
 *   2. REST 接口：建房、加入、设置、开始、称量、猜、离开、查房间
 *   3. SSE（Server-Sent Events）把房间快照实时推给房间内每个玩家
 *
 * 启动：node server/server.js
 * 端口：默认 3000，可用环境变量 PORT 覆盖
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const Room = require('./room.js');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;

/** roomId -> room */ const rooms = new Map();
/** roomId -> Map<playerId, ServerResponse> */ const streams = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/* ============================================================
 *  通用工具
 * ============================================================ */

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) {
        reject(new Error('body-too-large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); }
      catch (e) { reject(new Error('bad-json')); }
    });
    req.on('error', reject);
  });
}

function newId() {
  return crypto.randomBytes(8).toString('hex');
}

function newRoomId() {
  for (;;) {
    const id = String(100000 + crypto.randomInt(900000));
    if (!rooms.has(id)) return id;
  }
}

/** 服务器侧的 SSE 推送 */
function writeEvent(res, payload) {
  try {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  } catch (e) {
    // 连接已断开，交由 close 事件清理
  }
}

function broadcast(roomId) {
  const room = rooms.get(roomId);
  const subs = streams.get(roomId);
  if (!subs) return;

  if (!room) {
    for (const res of subs.values()) {
      writeEvent(res, { type: 'closed' });
      try { res.end(); } catch (e) { /* ignore */ }
    }
    streams.delete(roomId);
    return;
  }

  for (const [playerId, res] of subs) {
    writeEvent(res, { type: 'state', room: Room.serializeRoom(room, playerId) });
  }
}

/* ============================================================
 *  静态资源
 * ============================================================ */

/**
 * 解析并校验静态资源路径（纯函数，便于单测）
 * 注意：不能用 startsWith(ROOT) 判断越界——
 * ".../ball-weighing-system-evil/x" 也以 ".../ball-weighing-system" 为前缀。
 */
function resolveStaticPath(root, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (e) {
    return { ok: false, status: 400, error: 'bad-uri' };
  }
  if (rel.indexOf('\0') !== -1) return { ok: false, status: 400, error: 'bad-uri' };
  if (rel === '/' || rel === '') rel = '/index.html';

  const file = path.normalize(path.join(root, rel));
  const relative = path.relative(root, file);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    return { ok: false, status: 403, error: 'forbidden' };
  }
  return { ok: true, file };
}

function serveStatic(req, res, pathname) {
  const resolved = resolveStaticPath(ROOT, pathname);
  if (!resolved.ok) {
    return sendText(res, resolved.status, resolved.status === 403 ? 'Forbidden' : 'Bad Request');
  }
  const file = resolved.file;

  fs.readFile(file, (err, buf) => {
    if (err) return sendText(res, 404, 'Not Found');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

/* ============================================================
 *  REST 处理
 * ============================================================ */

function roomSummary(room) {
  return {
    id: room.id,
    status: room.status,
    round: room.round,
    hostName: (Room.findPlayer(room, room.hostId) || {}).name || '—',
    playerCount: room.players.length,
    maxPlayers: room.settings.maxPlayers,
    mode: room.settings.mode,
    N: room.settings.N,
    lives: room.settings.lives,
  };
}

function handleListRooms(res) {
  const list = [];
  for (const room of rooms.values()) list.push(roomSummary(room));
  list.sort((a, b) => (a.status === b.status ? a.id.localeCompare(b.id) : a.status === 'waiting' ? -1 : 1));
  sendJson(res, 200, { ok: true, rooms: list });
}

function handleCreateRoom(res, body) {
  const norm = Room.normalizeSettings(body.settings || {}, Room.DEFAULT_SETTINGS);
  if (!norm.ok) return sendJson(res, 400, { ok: false, error: norm.error });

  const playerId = newId();
  const room = Room.createRoom({
    id: newRoomId(),
    hostId: playerId,
    hostName: body.name,
    settings: norm.settings,
  });
  rooms.set(room.id, room);
  sendJson(res, 200, {
    ok: true,
    roomId: room.id,
    playerId,
    state: Room.serializeRoom(room, playerId),
  });
}

function handleJoin(room, res, body) {
  const playerId = newId();
  const result = Room.joinRoom(room, playerId, body.name);
  if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });

  broadcast(room.id);
  sendJson(res, 200, {
    ok: true,
    roomId: room.id,
    playerId,
    state: Room.serializeRoom(room, playerId),
  });
}

function handleSettings(room, res, body) {
  const result = Room.setSettings(room, body.playerId, body.settings);
  if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
  broadcast(room.id);
  sendJson(res, 200, {
    ok: true,
    state: Room.serializeRoom(room, body.playerId),
  });
}

function handleStart(room, res, body) {
  const result = Room.startRound(room, body.playerId);
  if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
  broadcast(room.id);
  sendJson(res, 200, {
    ok: true,
    round: result.round,
    state: Room.serializeRoom(room, body.playerId),
  });
}

function handleWeigh(room, res, body) {
  const result = Room.weigh(room, body.playerId, body.left, body.right);
  if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
  broadcast(room.id);
  sendJson(res, 200, { ok: true, outcome: result.outcome, count: result.count });
}

function handleGuess(room, res, body) {
  const result = Room.guess(room, body.playerId, body.ball);
  if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });

  // 无论是否触发结算，都同步一次最新状态
  broadcast(room.id);
  sendJson(res, 200, result);
}

function handleLeave(room, res, body) {
  const playerId = body.playerId;

  // 先把离开者的 SSE 断掉，避免它收到后续广播
  const subs = streams.get(room.id);
  if (subs && subs.has(playerId)) {
    const playerRes = subs.get(playerId);
    writeEvent(playerRes, { type: 'closed' });
    try { playerRes.end(); } catch (e) { /* ignore */ }
    subs.delete(playerId);
    if (subs.size === 0) streams.delete(room.id);
  }

  const result = Room.leaveRoom(room, playerId, { now: Date.now() });
  if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });

  if (result.closed) {
    rooms.delete(room.id);
    broadcast(room.id); // room 已不存在 → 通知并关闭所有连接
  } else {
    broadcast(room.id);
  }
  sendJson(res, 200, { ok: true, closed: result.closed });
}

/** SSE：把某个玩家的房间快照持续推给他 */
function handleEvents(req, res, roomId, playerId) {
  const room = rooms.get(roomId);
  if (!room) {
    // 对已删除/已失效的房间返回 204：按 SSE 规范浏览器会停止自动重连，
    // 避免旧标签页对不存在的房间无限重试（控制台刷 ERR_CONNECTION_RESET）。
    res.writeHead(204);
    res.end();
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');

  if (!streams.has(roomId)) streams.set(roomId, new Map());
  const subs = streams.get(roomId);
  const old = subs.get(playerId);
  if (old && old !== res) {
    try { old.end(); } catch (e) { /* ignore */ }
  }
  subs.set(playerId, res);

  writeEvent(res, { type: 'state', room: Room.serializeRoom(room, playerId) });

  const cleanup = () => {
    const current = streams.get(roomId);
    if (!current) return;
    if (current.get(playerId) === res) current.delete(playerId);
    if (current.size === 0) streams.delete(roomId);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
}

/* ============================================================
 *  路由
 * ============================================================ */

const ROOM_ROUTE = /^\/api\/rooms\/([A-Za-z0-9]+)(?:\/(join|settings|start|weigh|guess|leave|events))?$/;

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (pathname === '/api/rooms') {
    if (req.method === 'GET') return handleListRooms(res);
    if (req.method === 'POST') {
      const body = await readBody(req).catch(() => null);
      if (!body) return sendJson(res, 400, { ok: false, error: 'bad-json' });
      return handleCreateRoom(res, body);
    }
    return sendJson(res, 405, { ok: false, error: 'method' });
  }

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, app: 'ball-weighing-system', rooms: rooms.size });
  }

  const m = ROOM_ROUTE.exec(pathname);
  if (!m) return sendJson(res, 404, { ok: false, error: 'not-found' });

  const roomId = m[1];
  const action = m[2] || '';

  // SSE 必须排在房间存在性检查之前：房间已失效时要返回 204 让浏览器停止重连
  if (action === 'events') {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method' });
    const playerId = url.searchParams.get('playerId') || '';
    return handleEvents(req, res, roomId, playerId);
  }

  const room = rooms.get(roomId);
  if (!room) return sendJson(res, 404, { ok: false, error: 'no-room' });

  if (!action) {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method' });
    const playerId = url.searchParams.get('playerId') || '';
    return sendJson(res, 200, {
      ok: true,
      state: Room.serializeRoom(room, playerId),
    });
  }

  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method' });

  const body = await readBody(req).catch(() => null);
  if (!body) return sendJson(res, 400, { ok: false, error: 'bad-json' });
  body.playerId = body.playerId || '';

  switch (action) {
    case 'join': return handleJoin(room, res, body);
    case 'settings': return handleSettings(room, res, body);
    case 'start': return handleStart(room, res, body);
    case 'weigh': return handleWeigh(room, res, body);
    case 'guess': return handleGuess(room, res, body);
    case 'leave': return handleLeave(room, res, body);
    default: return sendJson(res, 404, { ok: false, error: 'not-found' });
  }
}

/* ============================================================
 *  服务器启动
 * ============================================================ */

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (e) {
    return sendText(res, 400, 'Bad Request');
  }

  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((err) => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: err.message || 'server-error' });
      else try { res.end(); } catch (e) { /* ignore */ }
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendText(res, 405, 'Method Not Allowed');
  }
  serveStatic(req, res, url.pathname);
});

// 每秒检查一次超时，到点自动结算并推送
const tickTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (Room.tick(room, { now })) broadcast(id);
  }
}, 1000);
tickTimer.unref();

// 心跳，防止代理断开空闲 SSE
const pingTimer = setInterval(() => {
  for (const subs of streams.values()) {
    for (const res of subs.values()) {
      try { res.write(': ping\n\n'); } catch (e) { /* ignore */ }
    }
  }
}, 15000);
pingTimer.unref();

if (require.main === module) {
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`端口 ${PORT} 已被占用：可能已经有一个服务在运行。`);
      console.error(`可直接访问 http://localhost:${PORT}/race.html`);
      console.error('或改用其他端口启动（PowerShell）：$env:PORT=3001; node server/server.js');
      process.exit(1);
    }
    throw err;
  });

  server.listen(PORT, () => {
    console.log(`竞速寻找奶龙服务已启动：http://localhost:${PORT}/race.html`);
    console.log(`（大厅列表接口：http://localhost:${PORT}/api/rooms）`);
  });
}

module.exports = { resolveStaticPath, server, rooms };
