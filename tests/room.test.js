/**
 * room.test.js —— 竞速寻找奶龙：房间与对局纯逻辑单元测试
 *
 * 覆盖：
 *   - 建房 / 加入 / 满员 / 进行中禁止加入
 *   - 房主转移、人数清零关闭房间
 *   - 房主设置权限与取值校验
 *   - 开始本轮、共享同一只隐藏奶龙
 *   - 称量结果正确、记录不泄露轻重、玩家间记录隔离
 *   - 猜错只扣机会且不泄答案；机会耗尽判负
 *   - 猜对判 found；必须全员结束才统一公布答案与排名
 *   - 超时结算
 *   - 下一轮重置
 *
 * 运行：node tests/room.test.js
 */

const path = require('path');
const Room = require(path.join(__dirname, '..', 'server', 'room.js'));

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
 * 测试辅助
 * ============================================================ */
let roomSeq = 0;
function newRoom(settings) {
  return Room.createRoom({
    id: 'R' + (++roomSeq),
    hostId: 'A',
    hostName: '甲',
    settings,
    now: 1000,
  });
}

/** 建立“2 人、已开始”的房间；rng 固定 0.99 → 12 球时 fake=11 */
function makeRunning(opts) {
  const o = opts || {};
  const room = newRoom(o.settings);
  Room.joinRoom(room, 'B', '乙');
  const startDeps = { rng: o.rng || (() => 0.99), now: o.now == null ? 1000 : o.now };
  const res = Room.startRound(room, 'A', startDeps);
  return { room, res, startDeps };
}

/** 让某玩家称量（默认左盘放 fake，右盘放 0 号） */
function weighOnce(room, playerId, fake, rng) {
  return Room.weigh(room, playerId, [fake], [0], { rng: rng || (() => 0.99) });
}

/* ============================================================
 * 用例
 * ============================================================ */
console.log(`${'='.repeat(52)}`);
console.log('竞速房间逻辑单元测试');
console.log(`${'='.repeat(52)}`);

/* --- 建房 --- */
section('建房与默认设置');
{
  const room = newRoom();
  assertEq(room.status, Room.STATUS.WAITING, '新房间处于等待状态');
  assertEq(room.round, 0, '新房间轮次为 0');
  assertEq(room.hostId, 'A', '首位玩家成为房主');
  assertEq(room.players.length, 1, '建房后房间内只有房主');
  assertEq(room.players[0].status, Room.PLAYER_STATUS.IDLE, '房主初始为 idle');
  assertEq(room.settings.mode, 'random', '默认难度 random');
  assertEq(room.settings.N, 12, '默认球数 12');
  assertEq(room.settings.maxPlayers, 4, '默认人数上限 4');
  assertEq(room.settings.lives, 3, '默认失败机会 3');
  assertEq(room.settings.roundSeconds, 300, '默认时限 300 秒');

  let threw = false;
  try { Room.createRoom({ id: 'X', hostId: 'A', hostName: '甲', settings: { N: 2 } }); }
  catch (e) { threw = true; }
  assert(threw, 'N=2 的非法设置应抛错');
}

/* --- 加入 / 满员 --- */
section('加入房间与人数上限');
{
  const room = newRoom({ maxPlayers: 2 });
  assertEq(Room.joinRoom(room, 'B', '乙').ok, true, '第二人可加入');
  assertEq(room.players.length, 2, '加入后人数为 2');

  const full = Room.joinRoom(room, 'C', '丙');
  assertEq(full.ok, false, '超过上限加入失败');
  assertEq(full.error, 'full', '失败原因为 full');

  const again = Room.joinRoom(room, 'B', '乙');
  assert(again.ok && again.player.id === 'B', '重复加入同一玩家应幂等');

  const clean = Room.joinRoom(room, 'C', '   ', undefined);
  assertEq(clean.ok, false, '满员时即便名字为空白仍失败');
}

/* --- 进行中禁止加入 --- */
section('进行中禁止加入');
{
  const { room } = makeRunning();
  const res = Room.joinRoom(room, 'C', '丙');
  assertEq(res.ok, false, '进行中无法加入');
  assertEq(res.error, 'running', '失败原因为 running');
}

/* --- 设置权限与校验 --- */
section('房主设置权限与校验');
{
  const room = newRoom();
  Room.joinRoom(room, 'B', '乙');

  assertEq(Room.setSettings(room, 'B', { N: 10 }).error, 'not-host', '非房主不能改设置');
  assertEq(Room.setSettings(room, 'A', { mode: 'bad' }).error, 'mode', '非法难度被拒绝');
  assertEq(Room.setSettings(room, 'A', { N: 41 }).error, 'N', '球数超上限被拒绝');
  assertEq(Room.setSettings(room, 'A', { N: 2 }).error, 'N', '球数低于下限被拒绝');
  assertEq(Room.setSettings(room, 'A', { maxPlayers: 1 }).error, 'maxPlayers', '人数上限非法被拒绝');
  assertEq(Room.setSettings(room, 'A', { lives: 9 }).error, 'lives', '机会数越界被拒绝');

  const ok = Room.setSettings(room, 'A', { N: 16, mode: 'fixed', lives: 2 });
  assertEq(ok.ok, true, '合法设置保存成功');
  assertEq(room.settings.N, 16, '球数已更新为 16');
  assertEq(room.settings.mode, 'fixed', '难度已更新为 fixed');
  assertEq(room.settings.lives, 2, '机会已更新为 2');

  const { room: running } = makeRunning();
  assertEq(Room.setSettings(running, 'A', { N: 10 }).error, 'already-started', '开局后禁止改设置');
}

/* --- 开始本轮 --- */
section('开始本轮');
{
  const room = newRoom();
  assertEq(Room.startRound(room, 'A', { rng: () => 0.5, now: 1000 }).error, 'need-players', '只有房主一人时无法开始');
  Room.joinRoom(room, 'B', '乙');
  assertEq(Room.startRound(room, 'B', { rng: () => 0.5, now: 1000 }).error, 'not-host', '非房主不能开始');

  const res = Room.startRound(room, 'A', { rng: () => 0.99, now: 1000 });
  assertEq(res.ok, true, '房主可开始本轮');
  assertEq(room.status, Room.STATUS.RUNNING, '开始后状态为 running');
  assertEq(room.round, 1, '轮次变为 1');
  assertEq(room.game.fake, 11, 'rng=0.99、N=12 → 隐藏奶龙为 11 号');
  assertEq(room.game.mode, 'random', '对局难度沿用房间设置');
  assertEq(room.deadline, 1000 + 300 * 1000, '截止时间 = 开始时间 + 时限');
  room.players.forEach((p) => {
    assertEq(p.status, Room.PLAYER_STATUS.PLAYING, `${p.name} 进入 playing`);
    assertEq(p.lives, room.settings.lives, `${p.name} 机会数等于设置`);
    assertEq(p.history.length, 0, `${p.name} 记录已清空`);
  });

  assertEq(Room.startRound(room, 'A', { rng: () => 0.99, now: 1000 }).error, 'running', '进行中不能重复开始');
}

/* --- 称量 --- */
section('称量与记录隔离');
{
  const { room } = makeRunning();
  const res = weighOnce(room, 'A', 11);
  // 奶龙在左盘且本轮偏轻（rng=0.99 → heavy=false）→ 右盘重
  assertEq(res.ok, true, '称量成功');
  assertEq(res.outcome, -1, '奶龙在左盘且偏轻 → 右重（-1）');
  assertEq(res.count, 1, '称量次数为 1');

  const heavyRes = weighOnce(room, 'A', 11, () => 0.1);
  assertEq(heavyRes.outcome, 1, '奶龙在左盘且偏重 → 左重（1）');

  const entry = room.players[0].history[0];
  assert(!('heavy' in entry), '记录的称量条目不包含 heavy（避免泄露轻重）');
  assertEq(entry.left.length, 1, '记录保存了左盘球');
  assertEq(entry.right.length, 1, '记录保存了右盘球');

  assertEq(room.players[1].history.length, 0, '另一名玩家看不到别人的称量记录');

  const bad = Room.weigh(room, 'A', [0], [1, 2], { rng: () => 0.5 });
  assertEq(bad.ok, false, '两边球数不等时称量失败');
  assertEq(bad.error, 'unbalanced', '失败原因为 unbalanced');

  const dup = Room.weigh(room, 'A', [0], [0], { rng: () => 0.5 });
  assertEq(dup.error, 'duplicate', '同一只球不能同时上两边');
}

/* --- 进行中不泄露答案 --- */
section('进行中不泄露答案');
{
  const { room } = makeRunning();
  const snap = Room.serializeRoom(room, 'A', { now: 2000 });
  assertEq(snap.result, null, '进行中 result 为 null');
  assertEq(JSON.stringify(snap).indexOf('"fake"'), -1, '进行中的快照不含 fake 字段');
  assertEq(snap.knownHeavy, null, 'random 难度不下发轻重');
  assertEq(snap.self.history.length, 0, 'self 带回了自己的历史（初始为空）');

  const fixedRoom = newRoom({ mode: 'fixed' });
  Room.joinRoom(fixedRoom, 'B', '乙');
  Room.startRound(fixedRoom, 'A', { rng: () => 0.99, now: 1000 });
  assertEq(Room.serializeRoom(fixedRoom, 'A', { now: 2000 }).knownHeavy, null, 'fixed 难度不下发轻重');
  assertEq(JSON.stringify(Room.serializeRoom(fixedRoom, 'A', { now: 2000 })).indexOf('"fake"'), -1,
    'fixed 难度进行中也不含 fake');
}

/* --- 猜错扣机会且不泄答案 --- */
section('猜错扣机会且不泄答案');
{
  const { room } = makeRunning();
  const res = Room.guess(room, 'A', 0, { now: 2000 });
  assertEq(res.ok, true, '猜测请求成功');
  assertEq(res.correct, false, '猜 0 号（非奶龙）判错');
  assertEq(res.livesLeft, 2, '失败机会从 3 扣到 2');
  assert(!('fake' in res), '猜错响应不含 fake');
  assert(!('answer' in res), '猜错响应不含答案');
  assertEq(room.players[0].status, Room.PLAYER_STATUS.PLAYING, '猜错后仍可继续');
  assertEq(room.status, Room.STATUS.RUNNING, '本轮仍在进行');
  assertEq(room.players[1].status, Room.PLAYER_STATUS.PLAYING, '其他玩家不受影响');

  Room.guess(room, 'A', 1, { now: 3000 });
  const last = Room.guess(room, 'A', 2, { now: 4000 });
  assertEq(last.correct, false, '第三次猜错');
  assertEq(last.livesLeft, 0, '机会扣到 0');
  assertEq(last.out, true, '机会耗尽该玩家判负');
  assertEq(room.players[0].status, Room.PLAYER_STATUS.OUT, '玩家状态变为 out');
  assert(!('fake' in last), '机会耗尽时依旧不泄答案');
  assertEq(room.status, Room.STATUS.RUNNING, '另一名玩家未结束，本轮继续');
}

/* --- 猜对 --- */
section('猜对与共享奶龙');
{
  const { room } = makeRunning();
  const a = Room.guess(room, 'A', 11, { now: 2500 });
  assertEq(a.ok, true, '猜测请求成功');
  assertEq(a.correct, true, '猜 11 号（奶龙）判对');
  assertEq(a.heavy, null, 'random 难度重不下发轻重');
  assertEq(a.settled, false, '仅一人找到，尚未结算');
  assertEq(room.players[0].status, Room.PLAYER_STATUS.FOUND, '玩家状态变为 found');
  assertEq(room.players[0].finishedAt, 1500, '记录本轮用时（2500-1000）');

  const again = Room.guess(room, 'A', 11, { now: 2600 });
  assertEq(again.error, 'not-playing', '已找到的玩家不能再猜');

  const b = Room.guess(room, 'B', 11, { now: 3000 });
  assertEq(b.correct, true, '另一名玩家猜同一只球也正确（全房共享奶龙）');
  assertEq(b.settled, true, '全员结束后立即结算');
  assertEq(room.status, Room.STATUS.SETTLED, '房间进入 settled');
}

/* --- 全员结束才统一公布 --- */
section('全员结束后统一公布答案与排名');
{
  const { room } = makeRunning();
  Room.guess(room, 'A', 11, { now: 2000 });           // A 找到
  assertEq(Room.serializeRoom(room, 'B', { now: 2100 }).result, null, 'B 未结束时看不到答案');
  assertEq(Room.serializeRoom(room, 'A', { now: 2100 }).result, null, 'A 找到也不能提前公布');

  Room.guess(room, 'B', 0, { now: 2200 });
  Room.guess(room, 'B', 1, { now: 2300 });
  const done = Room.guess(room, 'B', 2, { now: 2400 });
  assertEq(done.settled, true, '最后一人机会耗尽后结算');

  const snapA = Room.serializeRoom(room, 'A', { now: 2500 });
  assert(snapA.result !== null, '结算后快照带 result');
  assertEq(snapA.result.fake, 11, '公布奶龙为 11 号');
  assertEq(snapA.result.heavy, null, 'random 难度公布轻重为 null（无法判定）');
  assertEq(snapA.result.ranking[0].id, 'A', '找到者排名第一');
  assertEq(snapA.result.ranking[0].rank, 1, '第一名 rank 为 1');
  assertEq(snapA.result.ranking[1].rank, 2, '未找到者排第二');
  assertEq(snapA.result.ranking[1].found, false, '未找到者 found=false');
  assertEq(snapA.result.ranking[1].result, 'out', '未找到者结果为 out');
  assertEq(snapA.result.ranking[0].result, 'found', '找到者结果为 found');
  assert(snapA.result.ranking.every((r) => typeof r.timeMs === 'number'), '排行榜包含每人的用时');

  const snapB = Room.serializeRoom(room, 'B', { now: 2500 });
  assertEq(snapB.result.fake, 11, '所有玩家看到同一答案');
}

/* --- 超时结算 --- */
section('超时结算');
{
  const { room } = makeRunning();
  assertEq(Room.tick(room, { now: 1000 + 299 * 1000 }), false, '未到时限不结算');
  assertEq(Room.tick(room, { now: 1000 + 300 * 1000 }), true, '到时限立即结算');
  assertEq(room.status, Room.STATUS.SETTLED, '超时后状态为 settled');
  room.players.forEach((p) => {
    assertEq(p.status, Room.PLAYER_STATUS.OUT, `${p.name} 因超时判负`);
    assertEq(p.timedOut, true, `${p.name} 标记 timedOut`);
  });
  const snap = Room.serializeRoom(room, 'A', { now: 1000 + 300 * 1000 });
  assert(snap.result && snap.result.fake === 11, '超时结算同样公布答案');
  assertEq(Room.tick(room, { now: 999999999 }), false, '已结算的房间不再重复结算');
}

/* --- 下一轮重置 --- */
section('下一轮重置');
{
  const { room } = makeRunning();
  Room.guess(room, 'A', 11, { now: 2000 });
  Room.guess(room, 'B', 0, { now: 2100 });
  Room.guess(room, 'B', 1, { now: 2200 });
  Room.guess(room, 'B', 2, { now: 2300 });
  assertEq(room.status, Room.STATUS.SETTLED, '第一轮已结算');

  const res = Room.startRound(room, 'A', { rng: () => 0.1, now: 5000 });
  assertEq(res.ok, true, '结算后可开下一轮');
  assertEq(room.round, 2, '轮次递增为 2');
  assertEq(room.status, Room.STATUS.RUNNING, '重新进入 running');
  assertEq(room.game.fake, 1, '新一轮重新抽取奶龙（rng=0.1 → 1 号）');
  assertEq(room.deadline, 5000 + 300 * 1000, '新一轮截止时间重新计算');
  room.players.forEach((p) => {
    assertEq(p.lives, room.settings.lives, `${p.name} 机会恢复`);
    assertEq(p.history.length, 0, `${p.name} 记录清空`);
    assertEq(p.status, Room.PLAYER_STATUS.PLAYING, `${p.name} 重新参战`);
    assertEq(p.timedOut, false, `${p.name} 超时标记清除`);
  });
}

section('结算后配置下一轮，保留本轮回放');
{
  const { room } = makeRunning({ settings: { mode: 'fixed', N: 13, lives: 2 } });
  Room.guess(room, 'A', 12, { now: 2000 });
  Room.guess(room, 'B', 12, { now: 2200 });
  const before = Room.serializeRoom(room, 'A').result;
  assertEq(before.settings.N, 13, '回放快照记录开局球数');
  assertEq(Room.setSettings(room, 'B', { N: 4 }).error, 'not-host', '结算后非房主无修改权');
  assertEq(Room.setSettings(room, 'A', { N: 41 }).error, 'N', '结算后仍校验范围');
  assert(Room.setSettings(room, 'A', {
    mode: 'known', N: 4, lives: 1, maxPlayers: 2, roundSeconds: 60,
  }).ok, '结算后允许房主修改设置');
  const snap = Room.serializeRoom(room, 'B');
  assertEq(snap.settings.N, 4, '其他玩家能看到下一轮球数');
  assertEq(JSON.stringify(snap.result), JSON.stringify(before), '原答案、排行和回放设置不变');
  assertEq(Room.joinRoom(room, 'C', '丙').error, 'full', '新人数上限即时生效');
  Room.startRound(room, 'A', { now: 3000, rng: () => 0.99 });
  assertEq(room.game.N, 4, '新球数生效');
  assertEq(room.game.mode, 'known', '新难度生效');
  assertEq(room.players[0].lives, 1, '新机会数生效');
  assertEq(room.deadline, 63000, '新时限生效');
  assertEq(Room.serializeRoom(room, 'B').result, null, '新一轮开始后不再下发上一轮结果');
}

/* --- 离开房间 --- */
section('离开房间与房间关闭');
{
  // 房主中途离开：进行中、剩下的人全部结束则结算
  const { room } = makeRunning();
  Room.guess(room, 'B', 11, { now: 2000 });       // B 已找到
  const left = Room.leaveRoom(room, 'A', { now: 2100 });
  assertEq(left.ok, true, '玩家离开成功');
  assertEq(left.closed, false, '房间里还有人，不关闭');
  assertEq(left.hostChanged, true, '房主离开后转移房主');
  assertEq(room.hostId, 'B', '房主转给剩余玩家 B');
  assertEq(left.settled, true, '剩下的人已结束 → 立即结算');
  assertEq(room.status, Room.STATUS.SETTLED, '房间进入 settled');

  const last = Room.leaveRoom(room, 'B', { now: 2200 });
  assertEq(last.closed, true, '最后一人离开后房间关闭');
  assertEq(room.players.length, 0, '房间人数为 0');

  assertEq(Room.leaveRoom(room, 'B', { now: 2300 }).error, 'not-in-room', '离开不在房间的玩家报错');

  // 等待阶段离开不影响状态
  const waiting = newRoom();
  Room.joinRoom(waiting, 'B', '乙');
  Room.joinRoom(waiting, 'C', '丙');
  const res = Room.leaveRoom(waiting, 'A', { now: 2000 });
  assertEq(res.settled, false, '等待阶段离开不触发结算');
  assertEq(waiting.hostId, 'B', '等待阶段房主转移给下一个玩家');
  assertEq(waiting.status, Room.STATUS.WAITING, '等待阶段状态不变');
}

/* --- 结算后加入 --- */
section('结算后仍可加入房间（等待下一轮）');
{
  const { room } = makeRunning();
  Room.guess(room, 'A', 11, { now: 2000 });
  Room.guess(room, 'B', 11, { now: 2100 });
  const res = Room.joinRoom(room, 'C', '丙');
  assertEq(res.ok, true, '结算后允许新人加入等待下一轮');
  assertEq(room.players.length, 3, '人数增加到 3');
  const snap = Room.serializeRoom(room, 'C', { now: 2200 });
  assertEq(snap.self.status, Room.PLAYER_STATUS.IDLE, '新加入者处于 idle');
  assertEq(snap.result.ranking.length, 2, '排行榜只统计实际参局玩家，排除结算后加入者');
}

/* ============================================================
 * 汇总
 * ============================================================ */
console.log(`\n${'='.repeat(52)}`);
console.log(`通过: ${pass}  失败: ${fail}`);
console.log(`${'='.repeat(52)}`);
if (fail > 0) process.exit(1);
