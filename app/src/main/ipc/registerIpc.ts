/** IPC 注册：所有 handler 统一包装成 `{ ok, data }` / `{ ok:false, error }`（R7 §7.1）。 */

import { app, dialog, ipcMain, shell } from 'electron';
import type { BrowserWindow, OpenDialogOptions } from 'electron';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  ALLOWED_IMAGE_EXTENSIONS,
  DATA_VERSION,
  IPC_CHANNELS,
  SCHEMA_VERSION,
} from '../../shared/constants';
import type {
  AppInfo,
  AssignImagesInput,
  CharacterBundle,
  CreateCharacterInput,
  CreateKindInput,
  DeleteImagesInput,
  ImagePickResult,
  ImportImagePayload,
  ImportTarget,
  RemoveImageInput,
  SaveCharacterPayload,
  TermInput,
  UpdateKindInput,
  WriteReportInput,
} from '../../shared/ipc';
import { Recognizer } from '../ai/recognition';
import { jpeg } from '../ai/jpeg';
import type { SettingsUpdate } from '../../shared/ai';
import { assertWritable } from '../storage/dataRoot';
import { QwsError, toApiError } from '../storage/errors';
import { writeReportExport } from '../storage/exportWriter';
import type { QwsService } from '../storage/service';

export interface IpcContext {
  service: QwsService;
  getWindow: () => BrowserWindow | null;
}

/** 统一把 handler 的返回值/异常转成 ApiResult。 */
function register<TArgs extends unknown[], TResult>(
  channel: string,
  handler: (...args: TArgs) => Promise<TResult> | TResult,
): void {
  ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
    try {
      const data = await handler(...(args as TArgs));
      return { ok: true, data };
    } catch (error) {
      return { ok: false, error: toApiError(error) };
    }
  });
}

function registerWrite<TArgs extends unknown[], TResult>(
  context: IpcContext,
  channel: string,
  handler: (...args: TArgs) => Promise<TResult> | TResult,
): void {
  register<TArgs, TResult>(channel, async (...args) => {
    assertWritable(context.service.writable, context.service.root);
    return handler(...args);
  });
}

function assertTarget(target: ImportTarget): void {
  if (!target || (target.kind !== 'character' && target.kind !== 'term')) {
    throw new QwsError('INVALID_INPUT', '图片入库目标不合法');
  }
  if (target.kind === 'character' && !target.characterId) {
    throw new QwsError('INVALID_INPUT', '图片入库缺少角色 id');
  }
}

export function registerIpc(context: IpcContext): void {
  const { service } = context;
  const recognizer = new Recognizer(service, jpeg);
  registerWrite(context, IPC_CHANNELS.settingsSave, (input: SettingsUpdate) =>
    service.settings.save(input),
  );
  registerWrite(context, IPC_CHANNELS.aiRecognize, (id: string, target: string, refresh: boolean) =>
    recognizer.run(id, target, refresh),
  );
  register(IPC_CHANNELS.aiCancel, (id: string, target: string) => {
    recognizer.cancel(id, target);
    return null;
  });

  register<[], AppInfo>(IPC_CHANNELS.appGetInfo, async () => {
    let dataVersion = DATA_VERSION;
    let schemaVersion = SCHEMA_VERSION;
    let kindsVersion = 1;
    let backupDir: string | null = null;
    let migration: AppInfo['migration'] = null;
    try {
      const settings = await service.settings.get();
      dataVersion = settings.dataVersion;
      schemaVersion = settings.schemaVersion;
      kindsVersion = settings.kindsVersion ?? 1;
      migration = settings.migration ?? null;
      if (settings.migration?.backupDir) {
        try {
          await stat(path.join(service.root, settings.migration.backupDir));
          backupDir = settings.migration.backupDir;
        } catch {
          backupDir = null;
        }
      }
    } catch {
      /* 设置损坏时给默认版本号，启动流程已提示 */
    }
    return {
      dataRoot: service.root,
      writable: service.writable,
      dataVersion,
      schemaVersion,
      kindsVersion,
      backupDir,
      migration,
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron ?? '',
      platform: process.platform,
    };
  });

  register<[], null>(IPC_CHANNELS.appOpenDataRoot, async () => {
    const error = await shell.openPath(service.root);
    if (error) {
      throw new QwsError('IO_ERROR', `无法打开数据目录：${error}`, { path: service.root });
    }
    return null;
  });

  /* --------------------------------- 角色 --------------------------------- */

  register<[string?], Awaited<ReturnType<QwsService['characters']['list']>>>(
    IPC_CHANNELS.charactersList,
    (kindId) => service.characters.list(kindId),
  );

  register<[], Awaited<ReturnType<QwsService['characters']['listFailures']>>>(
    IPC_CHANNELS.charactersListFailures,
    () => service.characters.listFailures(),
  );

  // 只接收目录名；主进程解析并校验仍在 `角色/` 内，渲染层不能传任意绝对路径。
  register<[string], null>(IPC_CHANNELS.charactersRevealFolder, async (folder) => {
    const target = service.characters.resolveFolder(folder);
    if (!target) {
      throw new QwsError('INVALID_INPUT', `角色目录名不合法：${String(folder)}`, { folder });
    }
    try {
      await stat(target);
      shell.showItemInFolder(target);
    } catch {
      // 目录已被外部移除：退回打开 `角色/` 根目录，至少让用户能看到现场。
      const error = await shell.openPath(service.characters.directory);
      if (error) {
        throw new QwsError('IO_ERROR', `无法打开角色目录：${error}`, {
          path: service.characters.directory,
        });
      }
    }
    return null;
  });

  registerWrite<[CreateCharacterInput], CharacterBundle>(
    context,
    IPC_CHANNELS.charactersCreate,
    (input) => service.characters.create(input),
  );

  register<[string], CharacterBundle>(IPC_CHANNELS.charactersLoad, (characterId) =>
    service.characters.load(characterId),
  );

  registerWrite<[string, SaveCharacterPayload], Awaited<ReturnType<QwsService['characters']['save']>>>(
    context,
    IPC_CHANNELS.charactersSave,
    (characterId, payload) => service.characters.save(characterId, payload),
  );

  registerWrite<[string], null>(context, IPC_CHANNELS.charactersRemove, async (characterId) => {
    recognizer.cancel(characterId);
    await service.characters.remove(characterId);
    return null;
  });

  /* --------------------------------- 图片 --------------------------------- */

  register<[ImportTarget], ImagePickResult>(IPC_CHANNELS.imagesPick, async (target) => {
    assertTarget(target);
    const options: OpenDialogOptions = {
      title: target.kind === 'term' ? '选择词条参考图' : '选择图片',
      buttonLabel: '入库',
      filters: [{ name: '图片', extensions: [...ALLOWED_IMAGE_EXTENSIONS] }],
      properties: ['openFile', 'multiSelections'],
    };
    const window = context.getWindow();
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, files: [] };
    }

    const files = [];
    for (const filePath of result.filePaths) {
      const buffer = await readFile(filePath);
      const copy = new Uint8Array(buffer.byteLength);
      copy.set(buffer);
      files.push({
        originalName: filePath.split(/[\\/]/).pop() ?? 'image',
        byteSize: copy.byteLength,
        bytes: copy.buffer,
      });
    }
    return { canceled: false, files };
  });

  registerWrite<[ImportTarget, ImportImagePayload], Awaited<ReturnType<QwsService['images']['importBytes']>>>(
    context,
    IPC_CHANNELS.imagesImport,
    (target, payload) => {
      assertTarget(target);
      return service.images.importBytes(target, payload);
    },
  );

  /* --------------------------------- 词条 --------------------------------- */

  register<[], Awaited<ReturnType<QwsService['terms']['listWithStats']>>>(
    IPC_CHANNELS.termsList,
    () => service.terms.listWithStats(),
  );

  registerWrite<[TermInput], Awaited<ReturnType<QwsService['terms']['save']>>>(
    context,
    IPC_CHANNELS.termsSave,
    (input) => service.terms.save(input),
  );

  registerWrite<[string], null>(context, IPC_CHANNELS.termsRemove, async (termId) => {
    await service.terms.remove(termId);
    return null;
  });

  register<[string], Awaited<ReturnType<QwsService['terms']['references']>>>(
    IPC_CHANNELS.termsReferences,
    (termId) => service.terms.references(termId),
  );

  registerWrite<[ImportImagePayload], Awaited<ReturnType<QwsService['images']['importBytes']>>>(
    context,
    IPC_CHANNELS.termsImportImage,
    (payload) => service.images.importBytes({ kind: 'term' }, payload),
  );

  register<[], Awaited<ReturnType<QwsService['terms']['imageLibrary']>>>(
    IPC_CHANNELS.termsImageLibrary,
    () => service.terms.imageLibrary(),
  );

  registerWrite<[AssignImagesInput], Awaited<ReturnType<QwsService['terms']['assignImages']>>>(
    context,
    IPC_CHANNELS.termsAssignImages,
    (input) => service.terms.assignImages(input),
  );

  registerWrite<[RemoveImageInput], Awaited<ReturnType<QwsService['terms']['removeImage']>>>(
    context,
    IPC_CHANNELS.termsRemoveImage,
    (input) => {
      if (typeof input?.termId !== 'string' || typeof input?.fileName !== 'string') {
        throw new QwsError('INVALID_INPUT', '移除图片缺少 termId/fileName');
      }
      return service.terms.removeImage(input.termId, input.fileName);
    },
  );

  registerWrite<[DeleteImagesInput], Awaited<ReturnType<QwsService['terms']['deleteImages']>>>(
    context,
    IPC_CHANNELS.termsDeleteImages,
    (input) => service.terms.deleteImages(input),
  );

  /* --------------------------------- 品类 --------------------------------- */

  register<[], Awaited<ReturnType<QwsService['kinds']['getAll']>>>(
    IPC_CHANNELS.kindsList,
    () => service.kinds.getAll(),
  );

  registerWrite<[CreateKindInput], Awaited<ReturnType<QwsService['kinds']['create']>>>(
    context,
    IPC_CHANNELS.kindsCreate,
    (input) => service.kinds.create(input),
  );

  registerWrite<[UpdateKindInput], Awaited<ReturnType<QwsService['kinds']['update']>>>(
    context,
    IPC_CHANNELS.kindsUpdate,
    (input) => service.kinds.update(input),
  );

  registerWrite<[string], null>(context, IPC_CHANNELS.kindsRemove, async (kindId) => {
    const inUseCount = await service.characters.countByKind(kindId);
    const failures = await service.characters.listFailures();
    if (failures.length > 0) {
      throw new QwsError(
        'IN_USE',
        `有 ${failures.length} 个收藏品目录无法读取，无法确认品类引用，已拒绝删除`,
        { kindId, failures },
      );
    }
    await service.kinds.remove(kindId, inUseCount);
    return null;
  });

  /* ------------------------------- 模板 / 设置 ------------------------------ */

  register<[], Awaited<ReturnType<QwsService['templates']['getAll']>>>(
    IPC_CHANNELS.templatesGetAll,
    () => service.templates.getAll(),
  );

  registerWrite<[Parameters<QwsService['templates']['save']>[0]], Awaited<ReturnType<QwsService['templates']['save']>>>(
    context,
    IPC_CHANNELS.templatesSave,
    (template) => service.templates.save(template),
  );

  register<[], Awaited<ReturnType<QwsService['settings']['get']>>>(
    IPC_CHANNELS.settingsGet,
    () => service.settings.get(),
  );

  /* --------------------------------- 导出 --------------------------------- */

  register<[], string | null>(IPC_CHANNELS.exportChooseDirectory, async () => {
    // 测试 / 验收用：跳过系统目录选择框；正常启动不设置该环境变量。
    const preset = process.env.QWS_EXPORT_DIR?.trim();
    if (preset) return path.resolve(preset);
    const options: OpenDialogOptions = {
      title: '选择导出目录',
      buttonLabel: '导出到此处',
      properties: ['openDirectory', 'createDirectory'],
    };
    const window = context.getWindow();
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0] ?? null;
  });

  register<[WriteReportInput], Awaited<ReturnType<typeof writeReportExport>>>(
    IPC_CHANNELS.exportWriteReport,
    (input) => writeReportExport(service.root, service.characters, input),
  );
}

/** 关闭时移除全部 handler（测试 / 重载用）。 */
export function unregisterIpc(): void {
  for (const channel of Object.values(IPC_CHANNELS)) {
    if (channel === IPC_CHANNELS.appFlushRequest || channel === IPC_CHANNELS.appFlushDone) continue;
    ipcMain.removeHandler(channel);
  }
}
