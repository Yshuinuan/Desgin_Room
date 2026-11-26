/**
 * 划分态右检查器（P2，R12）：元素 / 容器 / 类别三态 + 什么都没选时的角色概览。
 * 清单只长在类别检查器里；模板弹层由结构树统一挂载。
 */

import { useMemo } from 'react';

import {
  characterProgress,
  unarchivedElements,
} from '../../../shared/domain';
import { useCharacterDoc, useCharacterMeta } from '../../stores/characterStore';
import { useSelectionStore } from '../../stores/selectionStore';
import { Tag } from '../../ui';
import { CategoryInspector } from './CategoryInspector';
import { ContainerInspector } from './ContainerInspector';
import { ElementInspector } from './ElementInspector';
import {
  buildPartitionTree,
  uncategorizedContainerCount,
  UNCATEGORIZED_KEY,
} from './partitionLogic';
import { usePartitionUiStore } from './partitionStore';
import { ProgressBar, Row, Section } from './partitionUi';
import './partition.css';

function Overview({ doc }: { doc: NonNullable<ReturnType<typeof useCharacterDoc>> }) {
  const meta = useCharacterMeta();
  const tree = useMemo(() => buildPartitionTree(doc), [doc]);
  const outfitCount = doc.categories.filter((category) => category.kind === 'outfit').length;
  const actionCount = doc.categories.filter((category) => category.kind === 'action').length;
  const disabledCount = doc.categories.filter((category) => category.disabled).length;
  const progress = characterProgress(doc.categories);
  const unarchived = unarchivedElements(doc).length;
  const uncategorizedContainers = uncategorizedContainerCount(doc);

  return (
    <div className="qws-partition-inspector">
      <div className="qws-partition-inspector__head qws-partition-inspector__head--overview">
        <div>
          <div className="qws-partition-inspector__title">{meta?.name ?? '角色概览'}</div>
          <div className="qws-partition-inspector__subtitle">{meta?.source.trim() || '原创'}</div>
        </div>
      </div>

      <div className="qws-partition-overview__summary">
        未归档 {unarchived} · 未归类容器 {uncategorizedContainers}
      </div>

      <Section title="类别">
        <Row label="服装套">{outfitCount} 套</Row>
        <Row label="动作条目">{actionCount} 个</Row>
        <Row label="停用">{disabledCount} 个</Row>
      </Section>

      <Section title="拆解进度" extra={`${progress}%`}>
        <ProgressBar percent={progress} />
        <p className="qws-partition-hint">只统计启用且清单非空的类别，取平均后向下取整。</p>
      </Section>

      <Section title="未归档">
        <Row label="未归档元素">
          {unarchived > 0 ? <Tag tone="warning">{unarchived}</Tag> : <Tag>全部已归档</Tag>}
        </Row>
        <Row label="未归类容器">{uncategorizedContainers} 个</Row>
        {tree.uncategorizedOnlyElementCount > 0 && (
          <p className="qws-partition-hint">
            另有 {tree.uncategorizedOnlyElementCount} 个元素只被未归类容器关联：不算未归档，但不会进报告章节。
          </p>
        )}
        <p className="qws-partition-hint">
          未归档 = 没有任何容器关联；被未归类容器关联的元素仍算已归档（A 口径）。
        </p>
      </Section>

      <Section title="画布">
        <Row label="元素总数">{doc.elements.length}</Row>
        <Row label="容器总数">{doc.containers.length}</Row>
      </Section>

      <p className="qws-partition-hint">
        在左侧结构树选类别 / 容器；在画布单击元素查看它被哪些容器关联。容器只能在划分态编辑。
      </p>
    </div>
  );
}

export function PartitionInspector() {
  const doc = useCharacterDoc();
  const elementIds = useSelectionStore((state) => state.elementIds);
  const containerIds = useSelectionStore((state) => state.containerIds);
  const focus = usePartitionUiStore((state) => state.focus);
  const selectedCategoryId = usePartitionUiStore((state) => state.selectedCategoryId);

  const selectedElements = useMemo(
    () => (doc ? doc.elements.filter((element) => elementIds.includes(element.id)) : []),
    [doc, elementIds],
  );
  const primaryContainer = useMemo(() => {
    if (!doc || containerIds.length === 0) return null;
    const id = containerIds[containerIds.length - 1];
    return doc.containers.find((container) => container.id === id) ?? null;
  }, [doc, containerIds]);
  const selectedCategory = useMemo(() => {
    if (!doc || !selectedCategoryId || selectedCategoryId === UNCATEGORIZED_KEY) return null;
    return doc.categories.find((category) => category.id === selectedCategoryId) ?? null;
  }, [doc, selectedCategoryId]);

  if (!doc) return <div className="qws-partition-inspector__empty">正在加载画布…</div>;

  if (focus === 'container' && primaryContainer) {
    return <ContainerInspector container={primaryContainer} />;
  }
  if (focus === 'category' && selectedCategory) {
    return <CategoryInspector category={selectedCategory} />;
  }
  if (focus === 'element' && selectedElements.length > 0) {
    return <ElementInspector elements={selectedElements} currentContainer={primaryContainer} />;
  }

  /* 选中对象消失后的兜底：按 元素 > 容器 > 类别 > 概览 展示。 */
  if (selectedElements.length > 0 && !primaryContainer && !selectedCategory) {
    return <ElementInspector elements={selectedElements} currentContainer={primaryContainer} />;
  }
  if (primaryContainer) return <ContainerInspector container={primaryContainer} />;
  if (selectedCategory) return <CategoryInspector category={selectedCategory} />;
  if (selectedElements.length > 0) {
    return <ElementInspector elements={selectedElements} currentContainer={primaryContainer} />;
  }
  return <Overview doc={doc} />;
}
