const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qws-ai-ui-'));
try {
  const env = { ...process.env, QWS_AI_TEST_ROOT: root };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(require('electron'), [path.join(__dirname, 'test-ai.cjs')], {
    env,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 90000,
  });
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
}
