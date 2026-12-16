/**
 * server.test.js —— 静态资源路径校验回归测试
 *
 * 覆盖：
 *   - 正常路径（含根路径映射 index.html）
 *   - ../ 越界
 *   - 前缀相似的兄弟目录越界（startsWith 写法曾可绕过）
 *   - 畸形 URI 与 NUL 字节
 *
 * 运行：node tests/server.test.js
 */

const path = require('path');
const { resolveStaticPath } = require(path.join(__dirname, '..', 'server', 'server.js'));

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) pass++;
  else { fail++; console.error(`  ✗ ${msg}`); }
}
function assertEq(actual, expected, msg) {
  if (actual === expected) pass++;
  else {
    fail++;
    console.error(`  ✗ ${msg}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`);
  }
}
function section(title) { console.log(`\n--- ${title} ---`); }

const ROOT = path.normalize(path.join(__dirname, '..'));

section('1. 合法路径');
assertEq(resolveStaticPath(ROOT, '/index.html').ok, true, '/index.html 允许');
assertEq(resolveStaticPath(ROOT, '/').file, path.join(ROOT, 'index.html'), '根路径映射到 index.html');
assertEq(resolveStaticPath(ROOT, '/js/dragon.js').ok, true, '子目录资源允许');

section('2. 越界路径');
assertEq(resolveStaticPath(ROOT, '/../package.json').ok, false, '../ 越界被拒绝');
assertEq(resolveStaticPath(ROOT, '/../package.json').status, 403, '越界返回 403');
const sibling = '/../ball-weighing-system-evil/secret.txt';
const bypass = resolveStaticPath(ROOT, sibling);
assertEq(bypass.ok, false, '前缀相似的兄弟目录被拒绝');
assertEq(bypass.status, 403, '前缀绕过返回 403');

section('3. 畸形输入');
assertEq(resolveStaticPath(ROOT, '/%').status, 400, '畸形 URI 返回 400');
assertEq(resolveStaticPath(ROOT, '/%00').status, 400, 'NUL 字节返回 400');

console.log(`\n==================================================`);
console.log(`测试完成：通过 ${pass}，失败 ${fail}`);
if (fail === 0) console.log('全部通过 ✓');
console.log('==================================================');
process.exitCode = fail === 0 ? 0 : 1;
