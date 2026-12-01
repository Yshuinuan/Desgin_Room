/**
 * 预加载（沙箱单文件）：只通过 contextBridge 暴露 `window.qws`，渲染进程不碰 fs / ipcRenderer 原件。
 * 注意：沙箱中的 preload 不能 require 本地模块，所以通道名在这里内联一份字面量；
 * `src/preload/channels.test.ts` 会校验它与 `shared/constants.ts` 的 IPC_CHANNELS 一致。
 */

import { contextBridge, ipcRenderer } from 'electron';

import type {
  ApiResult,
  AppInfo,
  AssignImagesInput,
  AssignImagesResult,
  CharacterBundle,
  CharacterFolderFailure,
  CreateCharacterInput,
  CreateKindInput,
  DeleteImagesInput,
  DeleteImagesResult,
  ImageLibraryResult,
  ImagePickResult,
  ImportedImage,
  ImportImagePayload,
  ImportTarget,
  QwsApi,
  RemoveImageInput,
  RemoveImageResult,
  SaveCharacterPayload,
  SaveResult,
  TermInput,
  TermReferencesResult,
  TermSaveResult,
  UpdateKindInput,
  WriteReportInput,
  WriteReportResult,
} from '../shared/ipc';
import type {
  AppSettings,
  CharacterSummary,
  ChecklistTemplate,
  KindConfig,
  TermWithStats,
} from '../shared/types';

const CHANNELS = {
  appGetInfo: 'qws:app:get-info',
  appOpenDataRoot: 'qws:app:open-data-root',
  appFlushRequest: 'qws:app:flush-request',
  appFlushDone: 'qws:app:flush-done',
  charactersList: 'qws:characters:list',
  charactersListFailures: 'qws:characters:list-failures',
  charactersRevealFolder: 'qws:characters:reveal-folder',
  charactersCreate: 'qws:characters:create',
  charactersLoad: 'qws:characters:load',
  charactersSave: 'qws:characters:save',
  charactersRemove: 'qws:characters:remove',
  imagesPick: 'qws:images:pick',
  imagesImport: 'qws:images:import',
  termsList: 'qws:terms:list',
  termsSave: 'qws:terms:save',
  termsRemove: 'qws:terms:remove',
  termsReferences: 'qws:terms:references',
  termsImportImage: 'qws:terms:import-image',
  termsImageLibrary: 'qws:terms:image-library',
  termsAssignImages: 'qws:terms:assign-images',
  termsRemoveImage: 'qws:terms:remove-image',
  termsDeleteImages: 'qws:terms:delete-images',
  kindsList: 'qws:kinds:list',
  kindsCreate: 'qws:kinds:create',
  kindsUpdate: 'qws:kinds:update',
  kindsRemove: 'qws:kinds:remove',
  templatesGetAll: 'qws:templates:get-all',
  templatesSave: 'qws:templates:save',
  settingsSave: 'qws:settings:save',
  aiRecognize: 'qws:ai:recognize',
  aiCancel: 'qws:ai:cancel',
  settingsGet: 'qws:settings:get',
  exportChooseDirectory: 'qws:export:choose-directory',
  exportWriteReport: 'qws:export:write-report',
} as const;

async function invoke<T>(channel: string, ...args: unknown[]): Promise<ApiResult<T>> {
  return (await ipcRenderer.invoke(channel, ...args)) as ApiResult<T>;
}

const api: QwsApi = {
  app: {
    getInfo: () => invoke<AppInfo>(CHANNELS.appGetInfo),
    openDataRoot: () => invoke<null>(CHANNELS.appOpenDataRoot),
    onFlushRequest: (handler) => {
      const listener = (_event: Electron.IpcRendererEvent, requestId: string): void => {
        void (async () => {
          let error: string | undefined;
          try {
            await handler();
          } catch (caught) {
            error = caught instanceof Error ? caught.message : String(caught);
          }
          ipcRenderer.send(CHANNELS.appFlushDone, { requestId, error });
        })();
      };
      ipcRenderer.on(CHANNELS.appFlushRequest, listener);
      return () => {
        ipcRenderer.removeListener(CHANNELS.appFlushRequest, listener);
      };
    },
  },
  characters: {
    list: (kindId?: string) => invoke<CharacterSummary[]>(CHANNELS.charactersList, kindId),
    listFailures: () => invoke<CharacterFolderFailure[]>(CHANNELS.charactersListFailures),
    revealFolder: (folder: string) => invoke<null>(CHANNELS.charactersRevealFolder, folder),
    create: (input: CreateCharacterInput) => invoke<CharacterBundle>(CHANNELS.charactersCreate, input),
    load: (characterId: string) => invoke<CharacterBundle>(CHANNELS.charactersLoad, characterId),
    save: (characterId: string, payload: SaveCharacterPayload) =>
      invoke<SaveResult>(CHANNELS.charactersSave, characterId, payload),
    remove: (characterId: string) => invoke<null>(CHANNELS.charactersRemove, characterId),
  },
  kinds: {
    list: () => invoke<KindConfig[]>(CHANNELS.kindsList),
    create: (input: CreateKindInput) => invoke<KindConfig>(CHANNELS.kindsCreate, input),
    update: (input: UpdateKindInput) => invoke<KindConfig>(CHANNELS.kindsUpdate, input),
    remove: (kindId: string) => invoke<null>(CHANNELS.kindsRemove, kindId),
  },
  images: {
    pick: (target: ImportTarget) => invoke<ImagePickResult>(CHANNELS.imagesPick, target),
    importImage: (target: ImportTarget, payload: ImportImagePayload) =>
      invoke<ImportedImage>(CHANNELS.imagesImport, target, payload),
  },
  terms: {
    list: () => invoke<TermWithStats[]>(CHANNELS.termsList),
    save: (input: TermInput) => invoke<TermSaveResult>(CHANNELS.termsSave, input),
    remove: (termId: string) => invoke<null>(CHANNELS.termsRemove, termId),
    references: (termId: string) => invoke<TermReferencesResult>(CHANNELS.termsReferences, termId),
    importImage: (payload: ImportImagePayload) =>
      invoke<ImportedImage>(CHANNELS.termsImportImage, payload),
    imageLibrary: () => invoke<ImageLibraryResult>(CHANNELS.termsImageLibrary),
    assignImages: (input: AssignImagesInput) =>
      invoke<AssignImagesResult>(CHANNELS.termsAssignImages, input),
    removeImage: (input: RemoveImageInput) =>
      invoke<RemoveImageResult>(CHANNELS.termsRemoveImage, input),
    deleteImages: (input: DeleteImagesInput) =>
      invoke<DeleteImagesResult>(CHANNELS.termsDeleteImages, input),
  },
  templates: {
    getAll: () => invoke<ChecklistTemplate[]>(CHANNELS.templatesGetAll),
    save: (template: ChecklistTemplate) =>
      invoke<ChecklistTemplate>(CHANNELS.templatesSave, template),
  },
  ai: {
    recognize: (id,element,refresh) => invoke(CHANNELS.aiRecognize,id,element,refresh),
    cancel: (id,element) => invoke(CHANNELS.aiCancel,id,element),
  },
  settings: {
    save: (input) => invoke(CHANNELS.settingsSave,input),
    get: () => invoke<AppSettings>(CHANNELS.settingsGet),
  },
  export: {
    chooseDirectory: () => invoke<string | null>(CHANNELS.exportChooseDirectory),
    writeReport: (input: WriteReportInput) =>
      invoke<WriteReportResult>(CHANNELS.exportWriteReport, input),
  },
};

contextBridge.exposeInMainWorld('qws', api);
