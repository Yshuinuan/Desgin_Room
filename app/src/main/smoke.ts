/**
 * 开发自检（仅当环境变量 `QWS_SMOKE_DIR` 存在时运行）：
 * - 默认：依次打开四条路由 + 未知路由兜底，截图并收集渲染层错误，写 `smoke-report.json`。
 * - `QWS_SMOKE_CREATE_UI=1`：在首页走页面级「新建」→ 品类页签 → 填名字 → 创建，验证建收藏品 → 进工作台。
 * - `QWS_SMOKE_ACTION=flush-close`：改一次元信息后立即关窗，验证关闭前强制落盘（AC11）。
 * 不参与正常启动流程。
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { BrowserWindow } from 'electron';

import { summarizeCharacter } from '../shared/domain';
import type { CharacterSummary } from '../shared/types';
import type { RendererConsoleEntry } from './window';
import type { QwsService } from './storage/service';

export interface SmokeOptions {
  window: BrowserWindow;
  service: QwsService;
  outputDir: string;
  consoleEntries: RendererConsoleEntry[];
}

interface SmokeStep {
  name: string;
  requested?: string;
  actualHash?: string;
  saveState?: string | null;
  errors?: unknown[];
  screenshot?: string;
  detail?: unknown;
}

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runSmoke(options: SmokeOptions): Promise<void> {
  const { window, service, outputDir, consoleEntries } = options;
  const directory = path.resolve(outputDir);
  await mkdir(directory, { recursive: true });

  const report: {
    startedAt: string;
    dataRoot: string;
    characterId: string | null;
    steps: SmokeStep[];
    console: RendererConsoleEntry[];
    bodyText: string;
    finishedAt?: string;
  } = {
    startedAt: new Date().toISOString(),
    dataRoot: service.root,
    characterId: null,
    steps: [],
    console: [],
    bodyText: '',
  };

  const execute = async <T>(script: string): Promise<T> =>
    (await window.webContents.executeJavaScript(script)) as T;

  try {
    const summaries = await service.characters.list();
    let character: CharacterSummary | undefined = summaries[0];
    if (!character) {
      const bundle = await service.characters.create({ name: '冒烟测试角色', source: '自检' });
      character = summarizeCharacter(bundle.meta, bundle.doc);
    }
    report.characterId = character.id;

    /* AC11：修改后 100ms 内关窗，验证关闭前强制落盘。 */
    if (process.env.QWS_SMOKE_ACTION === 'flush-close') {
      await execute(
        `window.location.hash = ${JSON.stringify(`#/character/${character.id}/workspace`)}; true`,
      );
      await wait(1500);
      const marker = process.env.QWS_SMOKE_NOTE ?? `flush-marker-${Date.now()}`;
      const applied = await execute<{
        applied: boolean;
        saveState: string;
        characterId: string | null;
        note: string | null;
      }>(`
        (() => {
          const dev = window.__qwsDev;
          const applied = dev.characterActions.setMeta({ note: ${JSON.stringify(marker)} });
          const state = dev.useCharacterStore.getState();
          return {
            applied,
            saveState: state.saveState,
            characterId: state.characterId,
            note: state.meta ? state.meta.note : null,
          };
        })()
      `);
      await writeFile(
        path.join(directory, 'flush-close.json'),
        `${JSON.stringify(
          { marker, characterId: character.id, applied, at: new Date().toISOString() },
          null,
          2,
        )}\n`,
        'utf8',
      );
      // 修改后不足 1 秒就请求关窗（由主进程发起，等价于点窗口 X）：
      // 主进程会通过 flush 握手要求渲染层强制落盘，再关闭窗口。
      await wait(100);
      options.window.close();
      return;
    }

    const steps: { name: string; hash: string }[] = [
      { name: 'home', hash: '#/' },
      { name: 'terms', hash: '#/terms' },
      { name: 'workspace-canvas', hash: `#/character/${character.id}/workspace` },
      {
        name: 'workspace-partition',
        hash: `#/character/${character.id}/workspace?mode=partition&focus=abc&category=cat1&container=con1`,
      },
      { name: 'report', hash: `#/character/${character.id}/report` },
      { name: 'unknown-route', hash: '#/no-such-route' },
    ];

    await wait(1200);
    for (const step of steps) {
      await execute(`window.location.hash = ${JSON.stringify(step.hash)}; true`);
      await wait(800);
      const image = await window.webContents.capturePage();
      const screenshot = path.join(directory, `smoke-${step.name}.png`);
      await writeFile(screenshot, image.toPNG());
      const errors = await execute<unknown[]>('window.__qwsDevErrors || []');
      const actualHash = await execute<string>('window.location.hash');
      const saveState = await execute<string | null>(
        `document.querySelector('[data-qws-save-state]')?.getAttribute('data-qws-save-state') ?? null`,
      );
      report.steps.push({
        name: step.name,
        requested: step.hash,
        actualHash,
        saveState,
        errors,
        screenshot,
      });
      console.log(`[smoke] ${step.name} → ${actualHash}`);
    }

    /* P4c/P6c：页面级唯一「新建」→ 品类页签 → 填名字 → 创建 → 自动跳工作台。 */
    if (process.env.QWS_SMOKE_CREATE_UI === '1') {
      const newName = process.env.QWS_SMOKE_NEW_NAME ?? '冒烟新建角色';
      await execute(`window.location.hash = '#/'; true`);
      await wait(700);
      const result = await execute<Record<string, unknown>>(`
        (async () => {
          const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          const buttonByText = (text) =>
            [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);
          const newButton = buttonByText('新建');
          if (!newButton) return { ok: false, reason: '页面级「新建」按钮未找到' };
          newButton.click();
          await sleep(400);
          const dialog = document.querySelector('.qws-create');
          if (!dialog) return { ok: false, reason: '建立收藏品弹窗未打开' };
          const kindTab = [...document.querySelectorAll('.qws-create__kindtabs [role="tab"]')]
            .find((item) => item.textContent?.trim() === '角色');
          if (!kindTab) return { ok: false, reason: '品类页签「角色」未找到' };
          kindTab.click();
          await sleep(150);
          const input = document.querySelector('.qws-create form input');
          if (!input) return { ok: false, reason: '收藏品名称输入框未找到' };
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(newName)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(200);
          const createButton = [...document.querySelectorAll('button')]
            .find((item) => item.textContent?.includes('创建并进入画布'));
          if (!createButton) return { ok: false, reason: '「创建并进入画布」按钮未找到' };
          if (createButton.disabled) return { ok: false, reason: '「创建并进入画布」仍 disabled' };
          createButton.click();
          await sleep(1800);
          return {
            ok: window.location.hash.includes('/workspace'),
            hash: window.location.hash,
            saveState: document.querySelector('[data-qws-save-state]')?.getAttribute('data-qws-save-state') ?? null,
            body: document.body.innerText.slice(0, 600),
          };
        })()
      `);
      report.steps.push({ name: 'ui-create-character', detail: result });
      console.log('[smoke] ui-create-character →', JSON.stringify(result));
    }

    /* 验证 qws:// 图片能在渲染层真实加载（AC7 的一半：图片只从数据根读取） */
    if (character.coverUrl) {
      const imageCheck = await execute<{
        ok: boolean;
        width: number;
        height: number;
        timeout?: boolean;
        error?: string;
      }>(`
        (async () => {
          const img = new Image();
          const loaded = new Promise((resolve) => {
            img.onload = () => resolve({ ok: true, width: img.naturalWidth, height: img.naturalHeight });
            img.onerror = () => resolve({ ok: false, width: 0, height: 0, error: 'onerror' });
          });
          const timedOut = new Promise((resolve) =>
            setTimeout(() => resolve({ ok: false, width: 0, height: 0, timeout: true }), 4000),
          );
          img.src = ${JSON.stringify(character.coverUrl)};
          return await Promise.race([loaded, timedOut]);
        })()
      `);
      report.steps.push({ name: 'qws-image', detail: imageCheck });
      console.log('[smoke] qws-image →', JSON.stringify(imageCheck));
    }

    report.bodyText = await execute<string>('document.body.innerText.slice(0, 2000)');
  } catch (error) {
    report.steps.push({ name: 'smoke-error', detail: String(error) });
    console.error('[smoke] 自检失败：', error);
  } finally {
    report.console = consoleEntries.slice(-200);
    report.finishedAt = new Date().toISOString();
    await writeFile(
      path.join(directory, 'smoke-report.json'),
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8',
    );
    console.log('[smoke] 报告已写入', path.join(directory, 'smoke-report.json'));
  }
}
