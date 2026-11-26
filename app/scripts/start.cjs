// 生产模式启动器：用 Electron 二进制加载构建产物（dist + dist-electron）。
// 与 dev / seed 一样剥掉 ELECTRON_RUN_AS_NODE，避免从 Electron 应用内启动的终端里退化成纯 Node。
const { spawn } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const electronBinary = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;
delete env.VITE_DEV_SERVER_URL;

const child = spawn(electronBinary, ['.', ...process.argv.slice(2)], {
  cwd: root,
  env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error('[start] 无法启动 Electron：', error);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`[start] Electron 被信号终止：${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 0);
});
