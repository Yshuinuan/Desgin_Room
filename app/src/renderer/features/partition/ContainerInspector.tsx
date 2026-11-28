/** 选中容器时的检查器（P2d）：标题、父/子关系、类别、颜色、备注、关联元素、补挂、删除。 */

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

import { ELEMENT_TYPE_LABELS } from '../../../shared/constants';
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
  setContainerParent,
  updateContainer,
} from './partitionCommands';
import {
  containerChildrenOf,
  containerNumber,
  containerParentOf,
  effectiveCategoryId,
  elementLabel,
  groupCategoriesByPreset,
  topLevelContainersOfGroup,
  validateContainerTitle,
} from './partitionLogic';
import { partitionUiActions, useCurrentKind } from './partitionStore';
import {
  ColorPalette,
  CommitInput,
  CommitTextarea,
  Section,
} from './partitionUi';
import './partition.css';

export function ContainerInspector({ container }: { container: Container }) {
  const doc = useCharacterDoc();
  const { kind } = useCurrentKind();
  const selectedElementIds = useSelectionStore((state) => state.elementIds);
  const effectiveCategory = doc ? effectiveCategoryId(doc, container) : null;
  const categoryGroups = doc ? groupCategoriesByPreset(doc, kind) : [];
  const parent = doc ? containerParentOf(doc, container) : null;
  const children = doc ? containerChildrenOf(doc, container.id) : [];
  const hasChildren = children.length > 0;
  const isChild = parent !== null;
  const canMoveCategory = !hasChildren && !isChild;
  const [categoryValue, setCategoryValue] = useState(effectiveCategory ?? '');
  const [parentValue, setParentValue] = useState(parent?.id ?? '');
  const number = doc ? containerNumber(doc, container.id) : '';

  useEffect(() => {
    setCategoryValue(effectiveCategory ?? '');
  }, [effectiveCategory, container.id]);

  useEffect(() => {
    setParentValue(parent?.id ?? '');
  }, [parent?.id, container.id]);

  const parentChoices = doc
    ? topLevelContainersOfGroup(doc, effectiveCategory).filter((item) => item.id !== container.id)
    : [];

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

  const changeParent = (value: string): void => {
    setParentValue(value);
    const ok = setContainerParent(container.id, value || null);
    if (!ok) setParentValue(parent?.id ?? '');
  };

  return (
    <div className="qws-partition-inspector">
      <div className="qws-partition-inspector__head">
        <Tag tone="accent">{isChild ? '子容器' : '容器'}</Tag>
        <span className="qws-partition-inspector__state">
          {number || `第 ${container.order} 节`} · 第 {container.order} 位
        </span>
      </div>

      <Field label="容器标题" hint="同一类别（或未分类组）下所有容器含子容器标题唯一">
        <CommitInput
          value={container.title}
          normalize={(raw) => raw.trim()}
          ariaLabel="容器标题"
          className="qws-partition-inspector__title-input"
          validate={(next) => {
            if (!doc) return '收藏品尚未加载完成';
            const result = validateContainerTitle(doc, effectiveCategory, next, container.id);
            return result.ok ? null : result.error;
          }}
          onCommit={(title) => updateContainer(container.id, { title })}
        />
      </Field>

      <Field
        label="所属父容器"
        hint={
          hasChildren
            ? '有自己的子容器，不能再成为子容器（最多两层）'
            : '可选同类别顶层容器；不选则为顶层容器'
        }
      >
        <Select
          value={parentValue}
          aria-label="所属父容器"
          disabled={hasChildren}
          onChange={(event) => changeParent(event.target.value)}
        >
          <option value="">无（顶层容器）</option>
          {parentChoices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {doc ? containerNumber(doc, choice.id) : ''} {choice.title}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        label="所属类别"
        hint={
          canMoveCategory
            ? '只有无父、无子的独立容器可以换类别'
            : '有父子关系的容器不能跨类别移动'
        }
      >
        <Select
          value={categoryValue}
          aria-label="所属类别"
          disabled={!canMoveCategory}
          onChange={(event) => changeCategory(event.target.value)}
        >
          <option value="">未分类</option>
          {categoryGroups.map((group) =>
            group.categories.length === 0 ? null : (
              <optgroup key={group.kindId} label={group.name}>
                {group.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                    {category.disabled ? '（停用）' : ''}
                  </option>
                ))}
              </optgroup>
            ),
          )}
        </Select>
      </Field>

      <Field label="颜色" hint={isChild ? '创建时默认继承父色，之后可单独改；父改色不级联' : undefined}>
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

      <Field label="顺序" hint="同父级内拖动排序；编号由类别/父级顺序计算，不落盘">
        <div className="qws-partition-static">
          {number} · 同父级第 {container.order} 位 · {effectiveCategory ? '有类别' : '未分类'}
        </div>
        {container.shape.kind === 'polygon' && (
          <p className="qws-partition-hint">
            多边形共 {container.shape.points.length} 个顶点：画布上拖顶点改形状，双击边插入顶点，选中顶点按 Delete 删除（至少 3 点）。
          </p>
        )}
      </Field>

      {hasChildren && (
        <Section title="子容器" extra={`${children.length} 个`}>
          <div className="qws-partition-linked">
            {children.map((child) => (
              <button
                type="button"
                className="qws-partition-linked__row qws-partition-linked__row--button"
                key={child.id}
                onClick={() => {
                  selectionActions.setContainers([child.id]);
                  partitionUiActions.setFocus('container');
                }}
              >
                <span className="qws-partition-linked__type">子</span>
                <span className="qws-partition-linked__name">{child.title}</span>
                <span className="qws-partition-linked__meta">
                  {doc ? containerNumber(doc, child.id) : ''}
                </span>
              </button>
            ))}
          </div>
          <p className="qws-partition-hint">在左侧结构树拖动子容器可提为顶层或换父；父容器删除时会级联。</p>
        </Section>
      )}

      <Section title="关联元素" extra={`${linkedElements.length} 个（直属）`}>
        {linkedElements.length === 0 ? (
          <p className="qws-partition-hint">
            还没有关联元素。新建容器会自动关联中心点在内的元素；父容器会跳过子容器范围。
          </p>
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
          补挂本容器范围内的元素（只增不减{hasChildren ? '，跳过子容器范围' : ''}）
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
          {hasChildren ? `删除容器及 ${children.length} 个子容器…` : '删除容器…'}
        </Button>
        <p className="qws-partition-hint">
          {hasChildren
            ? '父容器删除时会级联删除全部子容器；元素不删、会回未归档，可撤销。'
            : '只解除关联，容器里的元素原地不动；可撤销。'}
        </p>
      </Section>
    </div>
  );
}
