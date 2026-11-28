/**
 * 旧 templates IPC 的兼容适配层（v3）：
 * - 读取 character 品类在 品类.json 里的 outfit/action 预设清单；
 * - 写入也只改品类配置，不再创建或写 模板/服装.json、动作.json；
 * - 旧模板文件由迁移一次性合并，之后保留作备份。
 */

import { createBuiltinKinds } from '../../shared/kinds';
import { defaultTemplate } from '../../shared/templates';
import type { CategoryKind, ChecklistTemplate } from '../../shared/types';
import { KindRepository } from './kindsRepo';
import { validateTemplate } from './validate';

const TEMPLATE_KINDS: CategoryKind[] = ['outfit', 'action'];

export class TemplateRepository {
  private readonly kinds: KindRepository;

  constructor(root: string, kinds?: KindRepository) {
    this.kinds = kinds ?? new KindRepository(root);
  }

  async ensureDefaults(): Promise<void> {
    return;
  }

  async getAll(): Promise<ChecklistTemplate[]> {
    const templates: ChecklistTemplate[] = [];
    for (const kind of TEMPLATE_KINDS) {
      templates.push(await this.get(kind));
    }
    return templates;
  }

  async get(kind: CategoryKind): Promise<ChecklistTemplate> {
    let categoryPresets = createBuiltinKinds().find((item) => item.id === 'character')
      ?.categoryPresets;
    try {
      const character = await this.kinds.get('character');
      if (character) categoryPresets = character.categoryPresets;
    } catch {
      // 品类配置损坏时退回内置清单，让模板编辑器仍可打开；保存会走校验报错。
    }
    const preset = categoryPresets?.find((item) => item.id === kind);
    if (!preset) return defaultTemplate(kind);
    return {
      kind,
      items: preset.checklist.map((name, index) => ({ name, order: index + 1 })),
    };
  }

  async save(template: ChecklistTemplate): Promise<ChecklistTemplate> {
    const validated = validateTemplate(template, template.kind);
    const names = validated.items
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((item) => item.name);
    await this.kinds.setCategoryPresetChecklist('character', validated.kind, names);
    return validated;
  }
}
