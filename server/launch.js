'use strict';

// Windows 双击入口。直接使用现有服务，关闭启动窗口即可停止服务。
const { once } = require('node:events');
const { networkInterfaces } = require('node:os');
const { execFile } = require('node:child_process');
const { server } = require('./server.js');

async function isOurServer(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(1000),
      redirect: 'error',
    });
    if (!response.ok) return false;
    const health = await response.json();
    return health.ok === true && health.app === 'ball-weighing-system';
  } catch {
    return false;
  }
}

async function start() {
  const first = Number(process.env.PORT || 3000);
  if (!Number.isInteger(first) || first < 1 || first > 65535) {
    throw new Error('PORT 必须是 1～65535 的整数。');
  }
  const last = Math.min(first + 9, 65535);
  for (let port = first; port <= last; port++) {
    try {
      server.listen(port);
      await once(server, 'listening');
      return port;
    } catch (error) {
      if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
      if (await isOurServer(port)) return port;
      console.log(`端口 ${port} 不可用，已跳过。`);
    }
  }
  throw new Error(`端口 ${first}～${last} 均不可用，请关闭占用端口的程序或设置其他 PORT。`);
}

function showLanLinks(port) {
  // 优先显示常见的实体网卡，避免虚拟机、代理等地址干扰现场选择。
  const links = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const ip of addresses) {
      if (ip.family === 'IPv4' && !ip.internal && !ip.address.startsWith('169.254.')) {
        links.push({ name, address: ip.address });
      }
    }
  }
  const preferred = links.filter(link => /^(WLAN|Wi-?Fi|以太网|Ethernet|无线网络连接|本地连接)(\s+\d+)?$/i.test(link.name));
  for (const { name, address } of preferred.length ? preferred : links) {
    console.log(`局域网（${name}）  http://${address}:${port}/race.html`);
  }
}

async function main() {
  const port = await start();
  const url = `http://127.0.0.1:${port}/`;
  console.log(server.listening ? '多球称量系统已启动，请保留此窗口。关闭窗口即可停止服务。'
                               : '系统已在运行，将使用已有服务。');
  console.log(`本机首页  ${url}`);
  console.log(`竞速对战  ${url}race.html`);
  if (server.listening) showLanLinks(port);
  if (process.env.BROWSER === 'none') return;
  execFile('cmd.exe', ['/d', '/c', 'start', url], { windowsHide: true }, error => {
    if (error) {
      console.error(`无法自动打开浏览器，请手动访问 ${url}`);
      if (!server.listening) process.exitCode = 1;
    }
  });
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
