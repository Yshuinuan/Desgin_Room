/**
 * 品类配置仓库（06 §5.5、§9）：
 * - `品类.json` 是品类、预设类别、清单、词条类型、AI 提示词的唯一来源。
 * - 内置五类不可删；kindId 锁死；结构/builtIn 不可改；改提示词自动 +1 版本。
 * - `模板/服装.json`、`动作.json` 只用于旧数据合并，v3 不再写这两个文件。
 */

import path from 'node:path';

import {
  DIR_TEMPLATES,
  FILE_KINDS,
  KINDS_VERSION,
  TEMPLATE_FILES,
  LEGACY_TERM_KIND_IDS,
} from '../../shared/constants';
import {
  createBuiltinKinds,
  createCustomKind,
  defaultKindsConfig,
  isValidKindName,
  isValidTermKindId,
  normalizeKindName,
} from '../../shared/kinds';
import { createId } from '../../shared/ids';
import type {
  CategoryPreset,
  KindConfig,
  KindsConfig,
  KindStructure,
  TermKindOption,
} from '../../shared/types';
import type { CreateKindInput, UpdateKindInput } from '../../shared/ipc';
import { readJsonFile, readJsonFileIfExists, writeJsonFile } from './atomic';
import { QwsError } from './errors';
import { validateKindsConfig, validateTemplate } from './validate';

export interface EnsureKindsResult {
  created: boolean;
  mergedLegacyTemplates: boolean;
}

const LEGACY_TERM_SET = new Set<string>(LEGACY_TERM_KIND_IDS);

function clonePresets(presets: readonly CategoryPreset[]): CategoryPreset[] {
  return presets.map((preset) => ({ ...preset, checklist: [...preset.checklist] }));
}

export class KindRepository {
  readonly path: string;
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
    this.path = path.join(root, FILE_KINDS);
  }

  /** 首次启动写内置五类；旧 `模板/` 里用户改过的服装/动作清单只在首次创建时合并。 */
  async ensureDefaults(): Promise<EnsureKindsResult> {
    const existing = await readJsonFileIfExists(this.path);
    if (existing !== null) {
      validateKindsConfig(existing);
      return { created: false, mergedLegacyTemplates: false };
    }
    const config = defaultKindsConfig();
    const mergedLegacyTemplates = await this.mergeLegacyTemplates(config);
    await this.write(config);
    return { created: true, mergedLegacyTemplates };
  }

  /** 读取全部品类；文件缺失时返回内置默认值（不落盘，由 ensureDefaults 负责写）。 */
  async getAll(): Promise<KindConfig[]> {
    const raw = await readJsonFileIfExists(this.path);
    if (raw === null) return createBuiltinKinds();
    return validateKindsConfig(raw).kinds;
  }

  async get(kindId: string | null | undefined): Promise<KindConfig | undefined> {
    if (!kindId) return undefined;
    return (await this.getAll()).find((kind) => kind.id === kindId);
  }

  async create(input: CreateKindInput): Promise<KindConfig> {
    if (!isValidKindName(input?.name ?? '')) {
      throw new QwsError('INVALID_INPUT', '品类名不能为空且不超过 40 字');
    }
    const name = input.name.trim();
    const config = await this.readConfig();
    if (config.kinds.some((kind) => normalizeKindName(kind.name) === normalizeKindName(name))) {
      throw new QwsError('DUPLICATE_NAME', `品类「${name}」已存在`, { name });
    }

    let id = `kind-${createId(8)}`;
    while (config.kinds.some((kind) => kind.id === id)) id = `kind-${createId(8)}`;
    const defaults = createCustomKind(name, id);
    const structure: KindStructure =
      input.structure === 'strict' || input.structure === 'loose'
        ? input.structure
        : defaults.structure;
    const categoryPresets = input.categoryPresets?.length
      ? this.parsePresets(input.categoryPresets)
      : defaults.categoryPresets;
    const termKinds = input.termKinds?.length
      ? this.parseTermKinds(input.termKinds, id)
      : defaults.termKinds;

    const kind: KindConfig = {
      ...defaults,
      id,
      name,
      structure,
      categoryPresets,
      termKinds,
      aiPrompt: input.aiPrompt ?? '',
      promptVersion: 1,
    };
    this.assertTermKindIdsGloballyUnique(config, kind);
    const next: KindsConfig = { version: KINDS_VERSION, kinds: [...config.kinds, kind] };
    const validated = validateKindsConfig(next);
    await this.write(validated);
    return validated.kinds.find((item) => item.id === kind.id) as KindConfig;
  }

  async update(input: UpdateKindInput): Promise<KindConfig> {
    const config = await this.readConfig();
    const index = config.kinds.findIndex((kind) => kind.id === input?.id);
    if (index < 0) throw new QwsError('NOT_FOUND', `品类不存在：${String(input?.id)}`, { kindId: input?.id });
    const current = config.kinds[index];

    const name = input.name === undefined ? current.name : input.name.trim();
    if (!isValidKindName(name)) throw new QwsError('INVALID_INPUT', '品类名不能为空且不超过 40 字');
    if (
      normalizeKindName(name) !== normalizeKindName(current.name) &&
      config.kinds.some(
        (kind) => kind.id !== current.id && normalizeKindName(kind.name) === normalizeKindName(name),
      )
    ) {
      throw new QwsError('DUPLICATE_NAME', `品类「${name}」已存在`, { name });
    }

    // 预设类别：允许改名/改清单/追加，但不允许删掉已有 id，否则已建类别会在保存时校验失败。
    let categoryPresets = current.categoryPresets;
    if (input.categoryPresets !== undefined) {
      const nextPresets = this.parsePresets(input.categoryPresets);
      const missing = current.categoryPresets.filter(
        (preset) => !nextPresets.some((item) => item.id === preset.id),
      );
      if (missing.length > 0) {
        throw new QwsError(
          'INVALID_INPUT',
          `不能删除已被类别引用的预设类别：${missing.map((preset) => preset.id).join(' / ')}`,
          { missing: missing.map((preset) => preset.id) },
        );
      }
      categoryPresets = nextPresets;
    }

    const termKinds =
      input.termKinds === undefined
        ? current.termKinds
        : this.parseTermKinds(input.termKinds, current.id);

    const aiPrompt = input.aiPrompt === undefined ? current.aiPrompt : input.aiPrompt;
    const promptChanged = aiPrompt !== current.aiPrompt;
    let promptVersion =
      input.promptVersion === undefined ? current.promptVersion : input.promptVersion;
    if (!Number.isSafeInteger(promptVersion) || promptVersion < 1) {
      throw new QwsError('INVALID_INPUT', 'promptVersion 必须是正整数');
    }
    if (promptChanged) promptVersion = Math.max(promptVersion, current.promptVersion + 1);
    else promptVersion = Math.max(promptVersion, current.promptVersion);

    const updated: KindConfig = {
      ...current,
      name,
      categoryPresets,
      termKinds,
      aiPrompt,
      promptVersion,
    };
    const next: KindsConfig = {
      version: KINDS_VERSION,
      kinds: config.kinds.map((kind) => (kind.id === current.id ? updated : kind)),
    };
    this.assertTermKindIdsGloballyUnique(config, updated, current.id);
    const validated = validateKindsConfig(next);
    await this.write(validated);
    return validated.kinds.find((kind) => kind.id === current.id) as KindConfig;
  }

  /**
   * 删除自定义品类；`inUseCount > 0` 拒绝（有收藏品时禁止删，06 §9）。
   * 内置品类永远拒绝。
   */
  async remove(kindId: string, inUseCount = 0): Promise<void> {
    const config = await this.readConfig();
    const kind = config.kinds.find((item) => item.id === kindId);
    if (!kind) throw new QwsError('NOT_FOUND', `品类不存在：${kindId}`, { kindId });
    if (kind.builtIn) {
      throw new QwsError('INVALID_INPUT', `内置品类不能删除：${kind.name}`, { kindId });
    }
    if (inUseCount > 0) {
      throw new QwsError('IN_USE', `品类「${kind.name}」里还有 ${inUseCount} 个收藏品`, {
        kindId,
        count: inUseCount,
      });
    }
    const next: KindsConfig = {
      version: KINDS_VERSION,
      kinds: config.kinds.filter((item) => item.id !== kindId),
    };
    const validated = validateKindsConfig(next);
    await this.write(validated);
  }

  /**
   * 把旧 `模板/服装.json`、`动作.json` 合并进 character 的 outfit/action 预设。
   * 只改传入的内存对象，调用方负责落盘；文件保留不删。
   */
  async mergeLegacyTemplates(config: KindsConfig): Promise<boolean> {
    const character = config.kinds.find((kind) => kind.id === 'character');
    if (!character) return false;
    let merged = false;
    for (const categoryKind of ['outfit', 'action'] as const) {
      const filePath = path.join(this.root, DIR_TEMPLATES, TEMPLATE_FILES[categoryKind]);
      let raw: unknown;
      try {
        raw = await readJsonFileIfExists(filePath);
      } catch {
        // 旧模板损坏不影响迁移：保留文件，不合并。
        raw = null;
      }
      if (raw === null) continue;
      let names: string[];
      try {
        names = validateTemplate(raw, categoryKind).items
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((item) => item.name)
          .filter((name) => name.trim().length > 0);
      } catch {
        continue;
      }
      const presetId = categoryKind === 'outfit' ? 'outfit' : 'action';
      const preset = character.categoryPresets.find((item) => item.id === presetId);
      if (!preset) continue;
      preset.checklist = names;
      merged = true;
    }
    return merged;
  }

  /** 旧 templates IPC 的写入口：只改 character 某预设的清单，不写 `模板/`。 */
  async setCategoryPresetChecklist(
    kindId: string,
    presetId: string,
    checklist: readonly string[],
  ): Promise<void> {
    const config = await this.readConfig();
    const kind = config.kinds.find((item) => item.id === kindId);
    if (!kind) throw new QwsError('NOT_FOUND', `品类不存在：${kindId}`, { kindId });
    const preset = kind.categoryPresets.find((item) => item.id === presetId);
    if (!preset) {
      throw new QwsError('NOT_FOUND', `品类「${kind.name}」没有预设类别：${presetId}`, {
        kindId,
        presetId,
      });
    }
    preset.checklist = checklist.map((name) => name.trim()).filter((name) => name.length > 0);
    const validated = validateKindsConfig(config);
    await this.write(validated);
  }

  /** 迁移/测试可见：当前配置文件原文（不存在时为 null）。 */
  async readRaw(): Promise<unknown | null> {
    return readJsonFileIfExists(this.path);
  }

  private async readConfig(): Promise<KindsConfig> {
    const raw = await readJsonFile(this.path);
    return validateKindsConfig(raw);
  }

  private async write(config: KindsConfig): Promise<void> {
    await writeJsonFile(this.path, config);
  }

  private parsePresets(presets: CategoryPreset[]): CategoryPreset[] {
    const names = new Set<string>();
    for (const preset of presets) {
      if (!preset || typeof preset.id !== 'string' || preset.id.trim().length === 0) {
        throw new QwsError('INVALID_INPUT', '预设类别缺少 id');
      }
      if (typeof preset.name !== 'string' || preset.name.trim().length === 0) {
        throw new QwsError('INVALID_INPUT', `预设类别缺少名称：${preset.id}`);
      }
      const key = normalizeKindName(preset.name);
      if (names.has(key)) throw new QwsError('INVALID_INPUT', `预设类别重名：${preset.name}`);
      names.add(key);
    }
    if (presets.length === 0) {
      throw new QwsError('INVALID_INPUT', '至少需要 1 个预设类别');
    }
    return clonePresets(presets);
  }

  private parseTermKinds(options: TermKindOption[], kindId: string): TermKindOption[] {
    if (options.length === 0) throw new QwsError('INVALID_INPUT', '至少需要 1 个词条类型');
    const ids = new Set<string>();
    const result = options.map((option) => {
      const id = typeof option?.id === 'string' ? option.id.trim() : '';
      if (!isValidTermKindId(id)) {
        throw new QwsError('INVALID_INPUT', `词条类型 id 不合法：${String(option?.id)}`);
      }
      if (ids.has(id)) throw new QwsError('INVALID_INPUT', `词条类型 id 重复：${id}`);
      ids.add(id);
      const label = typeof option.label === 'string' ? option.label.trim() : '';
      if (!label) throw new QwsError('INVALID_INPUT', `词条类型缺少显示名：${id}`);
      return { id, label };
    });
    // 旧六值只能属于 character；自定义品类若想「其他」，用 <kindId>.other。
    for (const option of result) {
      if (LEGACY_TERM_SET.has(option.id) && kindId !== 'character') {
        throw new QwsError('INVALID_INPUT', `旧词条类型 id 只能用于角色品类：${option.id}`);
      }
    }
    return result;
  }

  private assertTermKindIdsGloballyUnique(
    config: KindsConfig,
    updated: KindConfig,
    ignoreKindId?: string,
  ): void {
    const seen = new Set<string>();
    for (const kind of config.kinds) {
      if (kind.id === ignoreKindId) continue;
      for (const option of kind.termKinds) seen.add(option.id);
    }
    for (const option of updated.termKinds) {
      if (seen.has(option.id)) {
        throw new QwsError('DUPLICATE_NAME', `词条类型 id 已被其他品类使用：${option.id}`, {
          termKindId: option.id,
        });
      }
      seen.add(option.id);
    }
  }
}
