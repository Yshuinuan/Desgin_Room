/** Electron 主进程入口：数据根、IPC、协议、窗口、菜单、单实例、退出落盘。 */

import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session } from 'electron';

import { APP_NAME, IPC_CHANNELS, QWS_SCHEME } from '../shared/constants';
import { FlushCoordinator } from './flush';
import { registerIpc } from './ipc/registerIpc';
import { buildAppMenu } from './menu';
import { handleQwsRequest } from './protocol/qwsProtocol';
import { runSmoke } from './smoke';
import { ensureDataRoot, resolveDataRoot } from './storage/dataRoot';
import { QwsService } from './storage/service';
import { createMainWindow, type RendererConsoleEntry } from './window';

protocol.registerSchemesAsPrivileged([
  {
    scheme: QWS_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: false,
    },
  },
]);

/** R7：主进程异常不能静默退出 / 静默吞掉；弹可读错误框并留控制台记录。 */
function reportMainError(title: string, error: unknown): void {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[qws] ${title}：`, error);
  try {
    dialog.showErrorBox(`${APP_NAME} · ${title}`, detail.slice(0, 2000));
  } catch {
    // 启动早期 / 无图形界面时 dialog 可能不可用，至少保留控制台日志。
  }
}

process.on('uncaughtException', (error) => {
  reportMainError('主进程未捕获异常', error);
  app.exit(1);
});

process.on('unhandledRejection', (reason) => {
  reportMainError('主进程未处理的 Promise 拒绝', reason);
});

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  let mainWindow: BrowserWindow | null = null;
  const flush = new FlushCoordinator();
  const consoleEntries: RendererConsoleEntry[] = [];
  let allowClose = false;
  let quitting = false;
  let closeInProgress = false;

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', (event) => {
    if (allowClose || quitting) return;
    const window = mainWindow;
    if (!window || window.isDestroyed()) return;
    event.preventDefault();
    quitting = true;
    void (async () => {
      const result = await flush.request(window);
      if (!result.ok && !window.isDestroyed()) {
        const choice = await dialog.showMessageBox(window, {
          type: 'warning',
          title: '保存未完成',
          message: '退出前未能确认数据已落盘',
          detail: result.error ?? '渲染进程没有在 2 秒内完成保存。',
          buttons: ['仍然退出', '取消'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        });
        if (choice.response !== 0) {
          quitting = false;
          return;
        }
      }
      allowClose = true;
      app.quit();
    })();
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });

  app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      console.error('[qws] 启动失败：', error);
      dialog.showErrorBox(`${APP_NAME} 启动失败`, String(error));
      app.quit();
    });

  async function bootstrap(): Promise<void> {
    const dataRoot = resolveDataRoot(app.getPath('documents'));
    const ensured = await ensureDataRoot(dataRoot);
    const service = new QwsService(dataRoot);
    service.writable = ensured.writable;

    if (!ensured.writable) {
      dialog.showErrorBox('数据目录不可写', ensured.error ?? `无法写入数据目录：${dataRoot}`);
    } else if (ensured.warnings.length > 0) {
      console.warn('[qws] 启动警告：', ensured.warnings.join(' / '));
    }

    registerIpc({ service, getWindow: () => mainWindow });
    ipcMain.on(IPC_CHANNELS.appFlushDone, (_event, payload: { requestId: string; error?: string }) => {
      flush.handleDone(payload);
    });

    protocol.handle(QWS_SCHEME, (request) =>
      handleQwsRequest(service.root, service.characters, request),
    );

    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => {
      callback(false);
    });

    Menu.setApplicationMenu(buildAppMenu(() => mainWindow, dataRoot));

    const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
    mainWindow = createMainWindow({
      onRendererConsole: (entry) => {
        if (!isDev && !process.env.QWS_SMOKE_DIR) return;
        consoleEntries.push(entry);
        if (entry.level === 'error' || entry.level === 'warning') {
          console.log(`[renderer:${entry.level}] ${entry.message} (${entry.source}:${entry.line})`);
        }
      },
    });

    if (ensured.writable && ensured.warnings.length > 0 && mainWindow) {
      const window = mainWindow;
      void dialog.showMessageBox(window, {
        type: 'warning',
        title: '数据提示',
        message: '部分数据文件读取异常',
        detail: ensured.warnings.join('\n'),
        buttons: ['知道了'],
        noLink: true,
      });
    }

    attachCloseHandler(mainWindow);

    mainWindow.on('closed', () => {
      mainWindow = null;
      if (process.platform !== 'darwin') app.quit();
    });

    if (process.env.QWS_SMOKE_DIR && mainWindow) {
      const window = mainWindow;
      window.webContents.once('did-finish-load', () => {
        void runSmoke({
          window,
          service,
          outputDir: process.env.QWS_SMOKE_DIR as string,
          consoleEntries,
        }).finally(() => {
          // flush-close 自检由窗口 close 事件接管退出，不能在这里直接 quit 抢跑。
          if (process.env.QWS_SMOKE_ACTION === 'flush-close') return;
          setTimeout(() => {
            allowClose = true;
            app.quit();
          }, 300);
        });
      });
    }
  }

  function attachCloseHandler(window: BrowserWindow): void {
    window.on('close', (event) => {
      if (allowClose) return;
      event.preventDefault();
      if (closeInProgress) return;
      closeInProgress = true;
      if (process.env.QWS_SMOKE_DIR) console.log('[smoke] close 事件：请求渲染层强制落盘');
      void (async () => {
        const result = await flush.request(window);
        if (process.env.QWS_SMOKE_DIR) {
          console.log('[smoke] flush 结果：', result.ok ? 'ok' : `失败（${result.error}）`);
        }
        if (!result.ok && !window.isDestroyed()) {
          const choice = await dialog.showMessageBox(window, {
            type: 'warning',
            title: '保存未完成',
            message: '关闭前未能确认数据已落盘',
            detail: result.error ?? '渲染进程没有在 2 秒内完成保存。',
            buttons: ['仍然关闭', '取消'],
            defaultId: 1,
            cancelId: 1,
            noLink: true,
          });
          if (choice.response !== 0) {
            closeInProgress = false;
            return;
          }
        }
        allowClose = true;
        closeInProgress = false;
        if (!window.isDestroyed()) window.close();
      })();
    });
  }
}
