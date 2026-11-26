// 种子数据启动器：先由 npm script 编译主进程，再由这里用 Electron 二进制运行 seedCli。
// 说明：某些终端环境会带 ELECTRON_RUN_AS_NODE=1（例如从 Electron 应用内启动的终端），
// 那会让 electron 以纯 Node 运行、拿不到 app API；这里显式剥掉再 spawn。
const { spawn } = require('node:child_process');
const path = require('node:path');

const electronBinary = require('electron');
const entry = path.join(__dirname, '..', 'dist-electron', 'main', 'seed', 'seedCli.js');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;

const child = spawn(electronBinary, [entry, ...process.argv.slice(2)], {
  cwd: path.join(__dirname, '..'),
  env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error('[seed] 无法启动 Electron：', error);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`[seed] Electron 被信号终止：${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 0);
});
