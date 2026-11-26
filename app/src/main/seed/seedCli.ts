/** 种子入口（在 Electron 主进程里运行，复用 app.getPath('documents') 保证路径与正式启动一致）。 */

import { app } from 'electron';

import { resolveDataRoot } from '../storage/dataRoot';
import { runSeed } from './seed';

const force = process.argv.includes('--force');

app
  .whenReady()
  .then(async () => {
    const root = resolveDataRoot(app.getPath('documents'));
    try {
      const result = await runSeed({ dataRoot: root, force, log: (message) => console.log(message) });
      if (result.skipped) {
        app.exit(0);
        return;
      }
      console.log('[seed] 完成。');
      app.exit(0);
    } catch (error) {
      console.error('[seed] 失败：', error);
      app.exit(1);
    }
  })
  .catch((error: unknown) => {
    console.error('[seed] 启动失败：', error);
    app.exit(1);
  });
