/** 选中容器时的检查器（P2，R12）：标题、所属类别、颜色、备注、关联元素、补挂、删除。 */

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

import { CATEGORY_KIND_LABELS, ELEMENT_TYPE_LABELS } from '../../../shared/constants';
import type { Container } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { Button, Field, IconButton, Select, Tag } from '../../ui';
import {
  associateSelectionToCurrentContainer,
  deleteContainer,
  moveContainerToCategory,
  refillCurrentContainer,
  removeElementFromContainer,
  updateContainer,
} from './partitionCommands';
import {
  CATEGORY_KIND_ORDER,
  effectiveCategoryId,
  elementLabel,
  validateContainerTitle,
} from './partitionLogic';
import { partitionUiActions } from './partitionStore';
import {
  ColorPalette,
  CommitInput,
  CommitTextarea,
  Section,
} from './partitionUi';
import './partition.css';

export function ContainerInspector({ container }: { container: Container }) {
  const doc = useCharacterDoc();
  const selectedElementIds = useSelectionStore((state) => state.elementIds);
  const effectiveCategory = doc ? effectiveCategoryId(doc, container) : null;
  const [categoryValue, setCategoryValue] = useState(effectiveCategory ?? '');

  useEffect(() => {
    setCategoryValue(effectiveCategory ?? '');
  }, [effectiveCategory, container.id]);

  const linkedElements = doc
    ? container.elementIds
        .map((elementId) => doc.elements.find((element) => element.id === elementId))
        .filter((element): element is NonNullable<typeof element> => Boolean(element))
    : [];

  const changeCategory = (value: string): void => {
    setCategoryValue(value);
    const ok = moveContainerToCategory(container.id, value || null);
    if (!ok) setCategoryValue(effectiveCategory ?? '');
  };

  return (
    <div className="qws-partition-inspector">
      <div className="qws-partition-inspector__head">
        <Tag tone="accent">容器</Tag>
        <span className="qws-partition-inspector__state">第 {container.order} 节</span>
      </div>

      <Field label="容器标题" hint="同一类别（或未分类组）内不允许重名">
        <CommitInput
          value={container.title}
          normalize={(raw) => raw.trim()}
          ariaLabel="容器标题"
          className="qws-partition-inspector__title-input"
          validate={(next) => {
            if (!doc) return '角色尚未加载完成';
            const result = validateContainerTitle(doc, effectiveCategory, next, container.id);
            return result.ok ? null : result.error;
          }}
          onCommit={(title) => updateContainer(container.id, { title })}
        />
      </Field>

      <Field label="所属类别" hint="改动后标题要在新组内唯一；顺序会追加到新组末尾">
        <Select
          value={categoryValue}
          aria-label="所属类别"
          onChange={(event) => changeCategory(event.target.value)}
        >
          <option value="">未分类</option>
          {CATEGORY_KIND_ORDER.map((kind) => {
            const categories = doc?.categories.filter((category) => category.kind === kind) ?? [];
            if (categories.length === 0) return null;
            return (
              <optgroup key={kind} label={CATEGORY_KIND_LABELS[kind]}>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                    {category.disabled ? '（停用）' : ''}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </Select>
      </Field>

      <Field label="颜色">
        <ColorPalette
          value={container.colorIndex}
          onChange={(colorIndex) => updateContainer(container.id, { colorIndex })}
        />
      </Field>

      <Field label="备注" hint="报告里排在这一节最前面">
        <CommitTextarea
          value={container.note}
          rows={3}
          placeholder="长文本备注，可留空"
          ariaLabel="容器备注"
          onCommit={(note) => updateContainer(container.id, { note })}
        />
      </Field>

      <Field label="顺序" hint="在左侧结构树拖动排序；顺序只影响报告，不影响叠放">
        <div className="qws-partition-static">
          第 {container.order} 节 · {effectiveCategory ? '有类别' : '未分类'}
        </div>
        {container.shape.kind === 'polygon' && (
          <p className="qws-partition-hint">
            多边形共 {container.shape.points.length} 个顶点：画布上拖顶点改形状，双击边插入顶点，选中顶点按 Delete 删除（至少 3 点）。
          </p>
        )}
      </Field>

      <Section title="关联元素" extra={`${linkedElements.length} 个`}>
        {linkedElements.length === 0 ? (
          <p className="qws-partition-hint">还没有关联元素。选中容器后画矩形会自动关联中心点在容器内的元素。</p>
        ) : (
          <div className="qws-partition-linked">
            {linkedElements.map((element) => (
              <div className="qws-partition-linked__row" key={element.id}>
                <button
                  type="button"
                  className="qws-partition-linked__main"
                  title="在画布上选中这个元素"
                  onClick={() => {
                    selectionActions.setElements([element.id]);
                    partitionUiActions.setFocus('element');
                  }}
                >
                  <span className="qws-partition-linked__type">
                    {ELEMENT_TYPE_LABELS[element.type]}
                  </span>
                  <span className="qws-partition-linked__name">{elementLabel(element)}</span>
                </button>
                <IconButton
                  label="移出关联（元素不删除）"
                  size="sm"
                  onClick={() => removeElementFromContainer(container.id, element.id)}
                >
                  <X size={13} />
                </IconButton>
              </div>
            ))}
          </div>
        )}

        <Button block onClick={() => refillCurrentContainer()}>
          补挂落在容器内的元素（只增不减）
        </Button>
        <Button
          block
          disabled={selectedElementIds.length === 0}
          onClick={() => associateSelectionToCurrentContainer()}
        >
          {selectedElementIds.length > 0
            ? `关联已选 ${selectedElementIds.length} 个元素`
            : '先在画布上选中元素'}
        </Button>
      </Section>

      <Section title="危险区" className="qws-partition-section--danger">
        <Button block variant="danger" onClick={() => void deleteContainer(container.id)}>
          删除容器…
        </Button>
        <p className="qws-partition-hint">只解除关联，容器里的元素原地不动；可撤销。</p>
      </Section>
    </div>
  );
}
