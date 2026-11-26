/** 模板仓库：两套全局清单模板可读可写（R11、01 §7.4）。 */

import path from 'node:path';

import { DIR_TEMPLATES, TEMPLATE_FILES } from '../../shared/constants';
import { defaultTemplate } from '../../shared/templates';
import type { CategoryKind, ChecklistTemplate } from '../../shared/types';
import { fileExists, readJsonFile, writeJsonFile } from './atomic';
import { validateTemplate } from './validate';

const TEMPLATE_KINDS: CategoryKind[] = ['outfit', 'action'];

export class TemplateRepository {
  private readonly templatesDir: string;

  constructor(root: string) {
    this.templatesDir = path.join(root, DIR_TEMPLATES);
  }

  /** 首次启动写入默认模板；已存在的不覆盖。 */
  async ensureDefaults(): Promise<void> {
    for (const kind of TEMPLATE_KINDS) {
      const filePath = this.filePathFor(kind);
      if (!(await fileExists(filePath))) {
        await writeJsonFile(filePath, defaultTemplate(kind));
      }
    }
  }

  async getAll(): Promise<ChecklistTemplate[]> {
    const templates: ChecklistTemplate[] = [];
    for (const kind of TEMPLATE_KINDS) {
      templates.push(await this.get(kind));
    }
    return templates;
  }

  async get(kind: CategoryKind): Promise<ChecklistTemplate> {
    const filePath = this.filePathFor(kind);
    if (!(await fileExists(filePath))) {
      const fallback = defaultTemplate(kind);
      await writeJsonFile(filePath, fallback);
      return fallback;
    }
    return validateTemplate(await readJsonFile(filePath), kind);
  }

  async save(template: ChecklistTemplate): Promise<ChecklistTemplate> {
    const validated = validateTemplate(template, template.kind);
    await writeJsonFile(this.filePathFor(validated.kind), validated);
    return validated;
  }

  private filePathFor(kind: CategoryKind): string {
    return path.join(this.templatesDir, TEMPLATE_FILES[kind]);
  }
}
