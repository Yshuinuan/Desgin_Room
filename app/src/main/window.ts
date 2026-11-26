/** 主窗口（R1）：1280×800、原生标题栏、沙箱渲染进程。 */

import { BrowserWindow, shell } from 'electron';
import path from 'node:path';

import { APP_NAME } from '../shared/constants';

export interface RendererConsoleEntry {
  level: string;
  message: string;
  source: string;
  line: number;
}

export interface MainWindowOptions {
  onRendererConsole?: (entry: RendererConsoleEntry) => void;
}

export function createMainWindow(options: MainWindowOptions = {}): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    title: APP_NAME,
    backgroundColor: '#f6f5f2',
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webSecurity: true,
    },
  });

  window.once('ready-to-show', () => window.show());

  // 不联网：页面内不允许开新窗口，外链交给系统浏览器（v1 也没有外链）。
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    if (url.startsWith('file://')) return;
    event.preventDefault();
  });

  if (options.onRendererConsole) {
    window.webContents.on('console-message', (details) => {
      options.onRendererConsole?.({
        level: details.level,
        message: details.message,
        source: details.sourceId,
        line: details.lineNumber,
      });
    });
  }

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }

  return window;
}
