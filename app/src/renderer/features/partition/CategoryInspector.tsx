/** 选中类别时的检查器（P2c）：字段、停用、清单、品类预设入口、删除。 */

import { useId } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  ACTION_TYPE_SUGGESTIONS,
  OUTFIT_TYPE_SUGGESTIONS,
} from '../../../shared/constants';
import { categoryKindId } from '../../../shared/kinds';
import type { Category } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { Button, Checkbox, Field, Tag } from '../../ui';
import { updateCategory, toggleCategoryDisabled } from './partitionCommands';
import { ChecklistEditor } from './ChecklistEditor';
import {
  categoryDeleteBlockReason,
  categoryPresetName,
  kindStructure,
  validateCategoryName,
} from './partitionLogic';
import { partitionUiActions, useCurrentKind } from './partitionStore';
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
  const navigate = useNavigate();
  const { kind } = useCurrentKind();
  const listId = useId();
  const presetId = categoryKindId(category);
  const presetName = categoryPresetName(kind, category);
  const suggestions =
    presetId === 'outfit'
      ? OUTFIT_TYPE_SUGGESTIONS
      : presetId === 'action'
        ? ACTION_TYPE_SUGGESTIONS
        : [];
  const checked = category.checklist.filter((item) => item.checked).length;
  const complete = category.checklist.length > 0 && checked === category.checklist.length;
  const deleteBlocked = doc ? categoryDeleteBlockReason(doc, kind, category.id) : null;
  const structure = kindStructure(kind);

  return (
    <div className="qws-partition-inspector">
      <div className="qws-partition-inspector__head">
        <Tag tone="accent">{presetName}</Tag>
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
        <Field label="类型标签" hint="来自旧建议值，也可自填（留空 = 未填）">
          <CommitInput
            value={category.typeLabel ?? ''}
            list={listId}
            placeholder={
              presetId === 'outfit'
                ? '默认 / 战斗 / 幻想…'
                : presetId === 'action'
                  ? '站姿 / 战斗 / 情绪…'
                  : '可空'
            }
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

        <Field
          label="出处说明"
          hint={
            presetId === 'outfit'
              ? '这套衣服出现在哪一话、哪张立绘'
              : presetId === 'action'
                ? '参考了哪部作品、哪张图'
                : '这个类别来自哪张图 / 哪段资料'
          }
        >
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
          {structure === 'strict'
            ? '当前品类是 strict：至少保留 1 个类别；停用后不进报告、不计入收藏品总进度。'
            : '当前品类是 loose：类别可随意增删；停用后不进报告、不计入收藏品总进度。'}
          容器和元素都保留，可随时重新启用。
        </p>
      </Section>

      <Section title="品类预设">
        <Field label="类别预设（建好后不可改）" hint="预设在「设置 → 品类」里维护">
          <div className="qws-partition-static">{presetName}</div>
        </Field>
        <p className="qws-partition-hint">
          预设类别与清单的修改只影响以后新建的类别；这份类别的名称、清单、进度不会被改动。
        </p>
        <Button block onClick={() => navigate('/settings')}>
          编辑品类预设（设置）
        </Button>
      </Section>

      <Section title="危险区" className="qws-partition-section--danger">
        <Button
          block
          variant="danger"
          disabled={Boolean(deleteBlocked)}
          title={deleteBlocked ?? undefined}
          onClick={() => partitionUiActions.requestDeleteCategory(category.id)}
        >
          删除类别…
        </Button>
        {deleteBlocked ? (
          <p className="qws-partition-hint is-warning">{deleteBlocked}</p>
        ) : (
          <p className="qws-partition-hint">
            删除时可选择「容器一起删」或「容器保留但不绑类别」；元素永远不删。
          </p>
        )}
      </Section>
    </div>
  );
}
