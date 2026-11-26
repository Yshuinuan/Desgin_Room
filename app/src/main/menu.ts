/** 应用菜单（R11）：关于（含数据目录）、打开数据目录、退出；开发模式多一个开发者工具。 */

import { app, dialog, Menu, shell } from 'electron';
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron';

import { APP_NAME } from '../shared/constants';

async function showAbout(window: BrowserWindow | null, dataRoot: string): Promise<void> {
  const options = {
    type: 'info' as const,
    title: `关于${APP_NAME}`,
    message: APP_NAME,
    detail: [
      '本地单人使用的角色拆解工作台。',
      '',
      `数据目录：${dataRoot}`,
      `应用版本：${app.getVersion()}`,
      `Electron：${process.versions.electron}`,
      `Node：${process.versions.node}`,
    ].join('\n'),
    buttons: ['确定'],
    noLink: true,
  };
  if (window && !window.isDestroyed()) await dialog.showMessageBox(window, options);
  else await dialog.showMessageBox(options);
}

export function buildAppMenu(
  getWindow: () => BrowserWindow | null,
  dataRoot: string,
): Menu {
  const template: MenuItemConstructorOptions[] = [
    {
      label: APP_NAME,
      submenu: [
        {
          label: `关于${APP_NAME}`,
          click: () => {
            void showAbout(getWindow(), dataRoot);
          },
        },
        { type: 'separator' },
        {
          label: '打开数据目录',
          click: () => {
            void shell.openPath(dataRoot);
          },
        },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
  ];

  if (process.env.VITE_DEV_SERVER_URL) {
    template.push({
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    });
  }

  return Menu.buildFromTemplate(template);
}
