/** 角色仓库：目录命名、增删改查、摘要与全量扫描（R3、R4、R5）。 */

import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  DIR_CHARACTERS,
  DIR_IMAGES,
  FILE_CANVAS,
  FILE_COLLECTION,
  FILE_LEGACY_CHARACTER,
} from '../../shared/constants';
import { summarizeCharacter, type CharacterDocRef } from '../../shared/domain';
import { legacyCategoryKind } from '../../shared/kinds';
import { createId, formatTimestampMinute, sanitizeFileBaseName } from '../../shared/ids';
import type { CanvasDoc, Category, CharacterMeta, CharacterSummary, KindConfig } from '../../shared/types';
import type { CharacterBundle, CreateCharacterInput, SaveCharacterPayload, SaveResult } from '../../shared/ipc';
import { fileExists, readJsonFile, writeJsonFile } from './atomic';
import { QwsError, errorMessage } from './errors';
import { KindRepository } from './kindsRepo';
import { validateCanvasDoc, validateCharacterMeta } from './validate';

export interface CharacterScanFailure {
  folder: string;
  path: string;
  message: string;
}

export interface CharacterScanResult {
  docs: CharacterDocRef[];
  /** 读取失败的角色目录；词条删除前用它确认「引用是否可判定」。 */
  failures: CharacterScanFailure[];
}

export interface CreateCharacterOptions {
  /** 仅供种子 / 测试固定 id 使用；正常调用不传。 */
  id?: string;
  createdAt?: Date;
}

export class CharacterRepository {
  private readonly charactersDir: string;
  private readonly kinds: KindRepository;
  private index: Map<string, string> | null = null;
  /** `list()` 刚扫描到的失败项；首页紧接着调用 `listFailures()` 时直接复用，避免读两遍。 */
  private lastListFailures: CharacterScanFailure[] | null = null;

  constructor(root: string, kinds?: KindRepository) {
    this.charactersDir = path.join(root, DIR_CHARACTERS);
    this.kinds = kinds ?? new KindRepository(root);
  }

  /** 数据根下 `收藏品/` 的绝对路径（主进程打开失败目录时用）。 */
  get directory(): string {
    return this.charactersDir;
  }

  async ensureDir(): Promise<void> {
    await mkdir(this.charactersDir, { recursive: true });
  }

  /** 列表摘要，按最近编辑倒序；传 kindId 时只返回该品类（P4c 两个页签）。坏目录跳过并记录。 */
  async list(kindId?: string): Promise<CharacterSummary[]> {
    const folders = await this.listFolders();
    const kindList = await this.kinds.getAll().catch(() => []);
    const kindNames = new Map(kindList.map((kind) => [kind.id, kind.name]));
    const summaries: CharacterSummary[] = [];
    const failures: CharacterScanFailure[] = [];
    for (const folder of folders) {
      try {
        const bundle = await this.loadFolder(folder);
        const itemKindId = bundle.meta.kindId ?? 'character';
        if (kindId && itemKindId !== kindId) continue;
        summaries.push(summarizeCharacter(bundle.meta, bundle.doc, kindNames.get(itemKindId)));
      } catch (error) {
        failures.push({
          folder,
          path: path.join(this.charactersDir, folder),
          message: errorMessage(error),
        });
        console.warn(`[qws] 跳过无法读取的收藏品目录 ${folder}：${errorMessage(error)}`);
      }
    }
    this.lastListFailures = failures;
    summaries.sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name, 'zh-Hans-CN'),
    );
    return summaries;
  }

  /** 某品类下的收藏品数量（品类删除保护用）。 */
  async countByKind(kindId: string): Promise<number> {
    return (await this.list(kindId)).length;
  }

  /**
   * 读取失败的角色目录（R5）。首页先 `list()` 再调用时直接复用同一轮扫描结果；
   * 单独调用则重新扫描（例如首页「重试」）。
   */
  async listFailures(): Promise<CharacterScanFailure[]> {
    if (this.lastListFailures !== null) return this.lastListFailures.map((failure) => ({ ...failure }));
    const { failures } = await this.scanAll();
    return failures;
  }

  /**
   * 把 IPC 传来的目录名解析成绝对路径。
   * 只接受单段目录名（不允许分隔符、`.`/`..`），并再次确认解析结果仍在 `角色/` 内。
   */
  resolveFolder(folder: string): string | null {
    if (typeof folder !== 'string') return null;
    const name = folder.trim();
    if (!name || name === '.' || name === '..') return null;
    if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) return null;
    const resolved = path.resolve(this.charactersDir, name);
    const relative = path.relative(this.charactersDir, resolved);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
    return resolved;
  }

  async create(input: CreateCharacterInput, options: CreateCharacterOptions = {}): Promise<CharacterBundle> {
    const name = (input.name ?? '').trim();
    if (name.length === 0) throw new QwsError('INVALID_INPUT', '收藏品名不能为空');
    const kindId = input.kindId?.trim() || 'character';
    const kind = await this.kinds.get(kindId);
    if (!kind) {
      throw new QwsError('INVALID_INPUT', `品类不存在：${kindId}`, { kindId });
    }

    const now = options.createdAt ?? new Date();
    const id = options.id ?? createId();
    if (await this.findFolder(id)) {
      throw new QwsError('VALIDATION_ERROR', `收藏品 id 已存在：${id}`, { id });
    }

    const meta: CharacterMeta = {
      id,
      kindId,
      name,
      aliases: [...(input.aliases ?? [])],
      source: (input.source ?? '').trim(),
      tags: [...(input.tags ?? [])],
      summary: input.summary ?? '',
      coverElementId: null,
      note: input.note ?? '',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    const doc: CanvasDoc = {
      characterId: id,
      // 06 §6.3：按品类预置建好类别与清单（角色两个、奇物一个）。
      categories: this.categoriesFromKind(kind),
      containers: [],
      elements: [],
    };
    validateCharacterMeta(meta, id);
    validateCanvasDoc(doc, id, { kind });

    const folderName = await this.allocateFolderName(name);
    const folderPath = path.join(this.charactersDir, folderName);
    try {
      await mkdir(path.join(folderPath, DIR_IMAGES), { recursive: true });
      await writeJsonFile(path.join(folderPath, FILE_COLLECTION), meta);
      await writeJsonFile(path.join(folderPath, FILE_CANVAS), doc);
    } catch (error) {
      await rm(folderPath, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    this.index?.set(id, folderName);
    return { meta, doc };
  }

  async load(characterId: string): Promise<CharacterBundle> {
    const folder = await this.findFolder(characterId);
    if (!folder) throw new QwsError('NOT_FOUND', `收藏品不存在：${characterId}`, { characterId });
    return this.loadFolder(folder);
  }

  async save(characterId: string, payload: SaveCharacterPayload): Promise<SaveResult> {
    const folder = await this.findFolder(characterId);
    if (!folder) throw new QwsError('NOT_FOUND', `收藏品不存在：${characterId}`, { characterId });

    const meta = validateCharacterMeta(payload?.meta, characterId);
    const folderPath = path.join(this.charactersDir, folder);
    const existingMeta = validateCharacterMeta(await this.readMetaFile(folderPath));
    if ((existingMeta.kindId ?? 'character') !== (meta.kindId ?? 'character')) {
      throw new QwsError('VALIDATION_ERROR', '收藏品建好后不能修改品类（kindId 已锁死）', {
        from: existingMeta.kindId ?? 'character',
        to: meta.kindId ?? 'character',
      });
    }
    const kind = await this.requireKind(meta.kindId ?? 'character');
    const doc = validateCanvasDoc(payload?.doc, characterId, { kind });
    await mkdir(path.join(folderPath, DIR_IMAGES), { recursive: true });

    // 先写画布再写元信息：两者都是原子替换，崩溃最多让 updatedAt 落后一步，不会产生半份文件。
    await writeJsonFile(path.join(folderPath, FILE_CANVAS), doc);
    await writeJsonFile(path.join(folderPath, FILE_COLLECTION), meta);
    return { savedAt: new Date().toISOString() };
  }

  async remove(characterId: string): Promise<void> {
    const folder = await this.findFolder(characterId);
    if (!folder) throw new QwsError('NOT_FOUND', `收藏品不存在：${characterId}`, { characterId });
    await rm(path.join(this.charactersDir, folder), { recursive: true, force: true });
    this.index?.delete(characterId);
  }

  /** 收藏品 id → 目录名（目录名只负责可读性，改名不改文件夹，R3）。 */
  async findFolder(characterId: string): Promise<string | null> {
    const cached = this.index?.get(characterId);
    if (cached) {
      if (await fileExists(path.join(this.charactersDir, cached))) return cached;
      this.index?.delete(characterId);
    }
    await this.rebuildIndex();
    return this.index?.get(characterId) ?? null;
  }

  /**
   * 扫描全部收藏品文档：词条引用统计、删除前引用检查用。
   * 读取失败的目录记入 failures，不抛出（不能因为一个坏目录让整个词条库打不开）。
   */
  async scanAll(): Promise<CharacterScanResult> {
    const folders = await this.listFolders();
    const docs: CharacterDocRef[] = [];
    const failures: CharacterScanFailure[] = [];
    const index = new Map<string, string>();

    for (const folder of folders) {
      const folderPath = path.join(this.charactersDir, folder);
      try {
        const bundle = await this.loadFolder(folder);
        index.set(bundle.meta.id, folder);
        docs.push({ characterId: bundle.meta.id, characterName: bundle.meta.name, doc: bundle.doc });
      } catch (error) {
        failures.push({
          folder,
          path: folderPath,
          message: errorMessage(error),
        });
      }
    }
    this.index = index;
    return { docs, failures };
  }

  private async loadFolder(folder: string): Promise<CharacterBundle> {
    const folderPath = path.join(this.charactersDir, folder);
    const meta = validateCharacterMeta(await this.readMetaFile(folderPath));
    const kind = await this.requireKind(meta.kindId ?? 'character');
    const doc = validateCanvasDoc(await readJsonFile(path.join(folderPath, FILE_CANVAS)), meta.id, {
      kind,
    });
    this.index?.set(meta.id, folder);
    return { meta, doc };
  }

  /** 优先读 v3 `收藏品.json`；兼容手工把 `角色.json` 放进目录的情况。 */
  private async readMetaFile(folderPath: string): Promise<unknown> {
    const collectionPath = path.join(folderPath, FILE_COLLECTION);
    if (await fileExists(collectionPath)) return readJsonFile(collectionPath);
    const legacyPath = path.join(folderPath, FILE_LEGACY_CHARACTER);
    if (await fileExists(legacyPath)) return readJsonFile(legacyPath);
    return readJsonFile(collectionPath);
  }

  private async requireKind(kindId: string): Promise<KindConfig> {
    const kind = await this.kinds.get(kindId);
    if (!kind) {
      throw new QwsError('VALIDATION_ERROR', `收藏品所属品类不存在：${kindId}`, { kindId });
    }
    return kind;
  }

  /** 按品类预设生成初始类别与清单（06 §6.3）。 */
  private categoriesFromKind(kind: KindConfig): Category[] {
    return kind.categoryPresets.map((preset, presetIndex) => ({
      id: createId(),
      kind: legacyCategoryKind(kind.id, preset.id),
      kindId: preset.id,
      name: preset.name,
      typeLabel: null,
      aliases: [],
      sourceNote: '',
      note: '',
      order: presetIndex + 1,
      disabled: false,
      checklist: preset.checklist.map((itemName, itemIndex) => ({
        id: createId(),
        name: itemName,
        checked: false,
        note: '',
        order: itemIndex + 1,
      })),
    }));
  }

  private async listFolders(): Promise<string[]> {
    try {
      const entries = await readdir(this.charactersDir, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new QwsError('IO_ERROR', `读取收藏品目录失败：${this.charactersDir}`, {
        path: this.charactersDir,
      });
    }
  }

  private async rebuildIndex(): Promise<void> {
    const folders = await this.listFolders();
    const index = new Map<string, string>();
    for (const folder of folders) {
      try {
        const raw = await this.readMetaFile(path.join(this.charactersDir, folder));
        if (raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string') {
          index.set((raw as { id: string }).id, folder);
        }
      } catch {
        /* 坏目录不进索引；list/scanAll 会报出来 */
      }
    }
    this.index = index;
  }

  private async allocateFolderName(name: string): Promise<string> {
    const base = sanitizeFileBaseName(name);
    const stamp = formatTimestampMinute();
    let candidate = `${base}-${stamp}`;
    let counter = 1;
    while (await fileExists(path.join(this.charactersDir, candidate))) {
      counter += 1;
      candidate = `${base}-${stamp}-${counter}`;
    }
    return candidate;
  }
}
