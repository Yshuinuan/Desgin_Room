import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const electronBin = require('electron');

/** 同步执行子进程并继承输出。 */
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', env: process.env });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} 退出码 ${code}`));
    });
  });
}

let server = null;
let electron = null;

async function main() {
  console.log('[dev] 编译主进程 / 预加载…');
  await run(process.execPath, [tscBin, '-p', 'tsconfig.electron.json']);

  console.log('[dev] 启动 Vite 开发服务器…');
  server = await createServer({ configFile: path.join(root, 'vite.config.mts') });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5273/';
  console.log(`[dev] 渲染层地址：${url}`);

  console.log('[dev] 启动 Electron…');
  const electronEnv = {
    ...process.env,
    NODE_ENV: 'development',
    VITE_DEV_SERVER_URL: url,
    QWS_DEV: '1',
  };
  // 某些终端环境会带 ELECTRON_RUN_AS_NODE=1，会让 electron 以纯 Node 运行、拿不到 app API。
  delete electronEnv.ELECTRON_RUN_AS_NODE;
  delete electronEnv.ELECTRON_NO_ATTACH_CONSOLE;

  electron = spawn(electronBin, ['.'], {
    cwd: root,
    stdio: 'inherit',
    env: electronEnv,
  });

  electron.on('exit', async (code) => {
    electron = null;
    await server?.close();
    server = null;
    process.exit(code ?? 0);
  });
}

async function shutdown() {
  if (electron) {
    electron.removeAllListeners('exit');
    electron.kill();
    electron = null;
  }
  await server?.close();
  server = null;
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

main().catch(async (error) => {
  console.error('[dev] 启动失败：', error);
  await server?.close();
  process.exit(1);
});
