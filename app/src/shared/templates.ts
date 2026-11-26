/** 默认模板：服装 10 项 / 动作 8 项（01 §7.4–§7.6，R4）。 */

import { DEFAULT_ACTION_CHECKLIST, DEFAULT_OUTFIT_CHECKLIST } from './constants';
import { createId } from './ids';
import type { CategoryKind, ChecklistItem, ChecklistTemplate } from './types';

/** 生成某一种类别的默认模板（全新对象，可安全修改）。 */
export function defaultTemplate(kind: CategoryKind): ChecklistTemplate {
  const names = kind === 'outfit' ? DEFAULT_OUTFIT_CHECKLIST : DEFAULT_ACTION_CHECKLIST;
  return {
    kind,
    items: names.map((name, index) => ({ name, order: index + 1 })),
  };
}

export function defaultTemplates(): ChecklistTemplate[] {
  return [defaultTemplate('outfit'), defaultTemplate('action')];
}

/** 把模板复制成一份类别清单（新建类别用；之后改模板不影响已建类别，01 §7.4）。 */
export function checklistFromTemplate(
  template: ChecklistTemplate,
  makeId: () => string = createId,
): ChecklistItem[] {
  return [...template.items]
    .sort((a, b) => a.order - b.order)
    .map((item, index) => ({
      id: makeId(),
      name: item.name.trim(),
      checked: false,
      note: '',
      order: index + 1,
    }));
}
