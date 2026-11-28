/**
 * 划分态右检查器（P2c）：元素 / 容器 / 类别三态 + 什么都没选时的收藏品概览。
 * 清单只长在类别检查器里；品类预设编辑入口跳设置页（P4c）。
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
  kindDisplayName,
  kindStructure,
  uncategorizedContainerCount,
  UNCATEGORIZED_KEY,
} from './partitionLogic';
import { useCurrentKind, usePartitionUiStore } from './partitionStore';
import { ProgressBar, Row, Section } from './partitionUi';
import './partition.css';

function Overview({ doc }: { doc: NonNullable<ReturnType<typeof useCharacterDoc>> }) {
  const meta = useCharacterMeta();
  const { kind } = useCurrentKind();
  const tree = useMemo(() => buildPartitionTree(doc, kind), [doc, kind]);
  const disabledCount = doc.categories.filter((category) => category.disabled).length;
  const progress = characterProgress(doc.categories);
  const unarchived = unarchivedElements(doc).length;
  const uncategorizedContainers = uncategorizedContainerCount(doc);
  const structure = kindStructure(kind);
  const kindName = kindDisplayName(kind, meta?.kindId);

  return (
    <div className="qws-partition-inspector">
      <div className="qws-partition-inspector__head qws-partition-inspector__head--overview">
        <div>
          <div className="qws-partition-inspector__title">{meta?.name ?? '收藏品概览'}</div>
          <div className="qws-partition-inspector__subtitle">
            {kindName} · {meta?.source.trim() || '原创'}
          </div>
        </div>
      </div>

      <div className="qws-partition-overview__summary">
        未归档 {unarchived} · 未归类容器 {uncategorizedContainers}
      </div>

      <Section title="类别">
        <Row label="品类">{kindName}</Row>
        <Row label="类别总数">{doc.categories.length} 个</Row>
        {tree.groups.map((group) => (
          <Row key={group.kindId} label={group.name}>
            {group.nodes.length} 个
          </Row>
        ))}
        <Row label="停用">{disabledCount} 个</Row>
        <p className="qws-partition-hint">
          当前品类结构：{structure === 'strict' ? 'strict（至少保留 1 个类别）' : 'loose（可删到 0 个）'}。
        </p>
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
