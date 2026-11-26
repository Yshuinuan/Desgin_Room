/** 选中类别时的检查器（P2，R12）：字段、停用、清单、模板入口、删除。 */

import { useId } from 'react';

import {
  ACTION_TYPE_SUGGESTIONS,
  CATEGORY_KIND_LABELS,
  OUTFIT_TYPE_SUGGESTIONS,
} from '../../../shared/constants';
import type { Category } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { Button, Checkbox, Field, Tag } from '../../ui';
import { updateCategory, toggleCategoryDisabled } from './partitionCommands';
import { ChecklistEditor } from './ChecklistEditor';
import { validateCategoryName } from './partitionLogic';
import { partitionUiActions } from './partitionStore';
import {
  CommitInput,
  CommitTextarea,
  joinCommaList,
  Section,
  splitCommaList,
} from './partitionUi';
import './partition.css';

export function CategoryInspector({ category }: { category: Category }) {
  const doc = useCharacterDoc();
  const listId = useId();
  const suggestions = category.kind === 'outfit' ? OUTFIT_TYPE_SUGGESTIONS : ACTION_TYPE_SUGGESTIONS;
  const checked = category.checklist.filter((item) => item.checked).length;
  const complete = category.checklist.length > 0 && checked === category.checklist.length;

  return (
    <div className="qws-partition-inspector">
      <div className="qws-partition-inspector__head">
        <Tag tone="accent">{CATEGORY_KIND_LABELS[category.kind]}</Tag>
        <span className={`qws-partition-inspector__state${complete ? ' is-complete' : ''}`}>
          {complete ? '已拆完' : '拆解中'}
        </span>
      </div>

      <Field label="类别名称" error={undefined}>
        <CommitInput
          value={category.name}
          normalize={(raw) => raw.trim()}
          ariaLabel="类别名称"
          validate={(next) => {
            if (!doc) return '角色尚未加载完成';
            const result = validateCategoryName(doc.categories, next, category.id);
            return result.ok ? null : result.error;
          }}
          onCommit={(name) => updateCategory(category.id, { name })}
          className="qws-partition-inspector__title-input"
        />
      </Field>

      <ChecklistEditor category={category} />

      <Section title="类别字段">
        <Field label="类型标签" hint="来自建议值，也可自填（留空 = 未填）">
          <CommitInput
            value={category.typeLabel ?? ''}
            list={listId}
            placeholder={category.kind === 'outfit' ? '默认 / 战斗 / 幻想…' : '站姿 / 战斗 / 情绪…'}
            ariaLabel="类型标签"
            onCommit={(value) => updateCategory(category.id, { typeLabel: value.trim() || null })}
          />
          <datalist id={listId}>
            {suggestions.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
        </Field>

        <Field label="别名" hint="多个用逗号 / 顿号分隔，用于搜索">
          <CommitInput
            value={joinCommaList(category.aliases)}
            placeholder="例如：巫女服、红白装"
            ariaLabel="类别别名"
            onCommit={(value) => updateCategory(category.id, { aliases: splitCommaList(value) })}
          />
        </Field>

        <Field label="出处说明" hint={category.kind === 'outfit' ? '这套衣服出现在哪一话、哪张立绘' : '参考了哪部作品、哪张图'}>
          <CommitInput
            value={category.sourceNote}
            placeholder="可空"
            ariaLabel="出处说明"
            onCommit={(value) => updateCategory(category.id, { sourceNote: value })}
          />
        </Field>

        <Field label="顺序" hint="在左侧结构树拖拽调整；顺序 = 报告章序">
          <div className="qws-partition-static">第 {category.order} 章</div>
        </Field>

        <Field label="备注">
          <CommitTextarea
            value={category.note}
            rows={3}
            placeholder="长文本备注，可留空"
            ariaLabel="类别备注"
            onCommit={(value) => updateCategory(category.id, { note: value })}
          />
        </Field>
      </Section>

      <Section title="状态">
        <Checkbox
          checked={category.disabled}
          onChange={() => toggleCategoryDisabled(category.id)}
          label="停用此类别"
        />
        <p className="qws-partition-hint">
          停用后不进报告、不计入角色总进度；容器和元素都保留，可随时重新启用。
        </p>
      </Section>

      <Section title="操作">
        <Button block onClick={() => partitionUiActions.openTemplateEditor()}>
          编辑全局模板
        </Button>
        <p className="qws-partition-hint">改模板只影响以后新建的类别，不会改这份清单。</p>
      </Section>

      <Section title="危险区" className="qws-partition-section--danger">
        <Button block variant="danger" onClick={() => partitionUiActions.requestDeleteCategory(category.id)}>
          删除类别…
        </Button>
        <p className="qws-partition-hint">
          删除时可选择「容器一起删」或「容器保留但不绑类别」；元素永远不删。
        </p>
      </Section>
    </div>
  );
}
