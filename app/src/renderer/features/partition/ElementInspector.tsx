/** 选中元素时的检查器（P2，R12）：被哪些容器关联、勾选/取消、未归档状态、当前容器入口。 */

import { useMemo } from 'react';

import { ELEMENT_TYPE_LABELS } from '../../../shared/constants';
import { containersOfElement } from '../../../shared/domain';
import type { CanvasDoc, CanvasElement, Container } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { Button, Checkbox, Tag } from '../../ui';
import {
  associateElementsToCurrentContainer,
  toggleElementAssociation,
} from './partitionCommands';
import {
  containerNumber,
  containerParentOf,
  elementLabel,
} from './partitionLogic';
import { partitionUiActions } from './partitionStore';
import { Section } from './partitionUi';
import './partition.css';

interface ElementInspectorProps {
  elements: CanvasElement[];
  currentContainer: Container | null;
}

function containerText(doc: CanvasDoc, container: Container): string {
  const category = container.categoryId
    ? doc.categories.find((item) => item.id === container.categoryId)
    : undefined;
  const parent = containerParentOf(doc, container);
  const number = containerNumber(doc, container.id);
  const title = container.title || '（未命名容器）';
  return parent
    ? `${category ? category.name : '未分类'} / ${parent.title} › ${number} ${title}（子容器）`
    : `${category ? category.name : '未分类'} / ${number} ${title}`;
}

function CurrentContainerEntry({ container, number }: { container: Container | null; number: string }) {
  if (!container) return null;
  return (
    <button
      type="button"
      className="qws-partition-current-container"
      onClick={() => partitionUiActions.setFocus('container')}
      title="切到容器检查器"
    >
      <span className="qws-partition-current-container__label">当前容器</span>
      <span className="qws-partition-current-container__name">
        {number ? `${number} ` : ''}
        {container.title}
      </span>
      <span className="qws-partition-current-container__arrow">打开容器检查器 →</span>
    </button>
  );
}

export function ElementInspector({ elements, currentContainer }: ElementInspectorProps) {
  const doc = useCharacterDoc();
  const containerIds = useSelectionStore((state) => state.containerIds);
  const elementIds = useSelectionStore((state) => state.elementIds);

  const single = elements.length === 1 ? elements[0] : null;
  const singleContainers = useMemo(
    () => (doc && single ? containersOfElement(doc, single.id) : []),
    [doc, single],
  );
  const unarchivedCount = useMemo(
    () =>
      doc
        ? elements.filter((element) => containersOfElement(doc, element.id).length === 0).length
        : 0,
    [doc, elements],
  );

  if (!doc) return <div className="qws-partition-inspector__empty">正在加载画布…</div>;

  if (single) {
    const associatedIds = new Set(singleContainers.map((container) => container.id));
    return (
      <div className="qws-partition-inspector">
        <div className="qws-partition-inspector__head">
          <Tag tone="accent">{ELEMENT_TYPE_LABELS[single.type]}</Tag>
          {singleContainers.length === 0 ? (
            <Tag tone="warning">未归档</Tag>
          ) : (
            <span className="qws-partition-inspector__state">
              被 {singleContainers.length} 个容器关联
            </span>
          )}
        </div>
        <div className="qws-partition-element-title">{elementLabel(single)}</div>
        <p className="qws-partition-hint">划分态元素只读；这里只改它和容器的关联。</p>

        <CurrentContainerEntry
          container={currentContainer}
          number={currentContainer ? containerNumber(doc, currentContainer.id) : ''}
        />

        <Section title="被这些容器关联" extra={`${singleContainers.length} 个`}>
          {doc.containers.length === 0 ? (
            <p className="qws-partition-hint">这个角色还没有容器，先在画布上画一个。</p>
          ) : (
            <div className="qws-partition-links">
              {doc.containers.map((container) => (
                <Checkbox
                  key={container.id}
                  checked={associatedIds.has(container.id)}
                  onChange={(checked) => toggleElementAssociation(single.id, container.id, checked)}
                  label={
                    <span className="qws-partition-links__label">
                      {containerText(doc, container)}
                      <span className="qws-partition-links__count">
                        {container.elementIds.length}
                      </span>
                    </span>
                  }
                />
              ))}
            </div>
          )}
          {singleContainers.length === 0 && (
            <p className="qws-partition-hint is-warning">
              还没有被任何容器关联。勾选上面的容器即可手动归档。
            </p>
          )}
        </Section>

        <Section title="反查">
          {singleContainers.length === 0 ? (
            <p className="qws-partition-hint">未归档：没有任何容器关联它。</p>
          ) : (
            <ul className="qws-partition-reverse">
              {singleContainers.map((container) => (
                <li key={container.id}>
                  <button
                    type="button"
                    onClick={() =>
                      partitionUiActions.selectContainer(
                        container.id,
                        container.categoryId &&
                          doc.categories.some((category) => category.id === container.categoryId)
                          ? container.categoryId
                          : null,
                      )
                    }
                  >
                    {containerText(doc, container)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="批量操作">
          <Button
            block
            disabled={!currentContainer}
            onClick={() => associateElementsToCurrentContainer([single.id])}
          >
            {currentContainer ? `关联到当前容器：${currentContainer.title}` : '先选中一个容器'}
          </Button>
          <p className="qws-partition-hint">
            已选 {elementIds.length} 个元素；Shift+单击可多选。
          </p>
        </Section>
      </div>
    );
  }

  return (
    <div className="qws-partition-inspector">
      <div className="qws-partition-inspector__head">
        <Tag tone="accent">已选 {elements.length} 个元素</Tag>
        {unarchivedCount > 0 ? (
          <Tag tone="warning">{unarchivedCount} 个未归档</Tag>
        ) : (
          <span className="qws-partition-inspector__state">全部已归档</span>
        )}
      </div>

      <CurrentContainerEntry
        container={currentContainer}
        number={currentContainer ? containerNumber(doc, currentContainer.id) : ''}
      />

      <Section title="选中内容">
        <div className="qws-partition-linked">
          {elements.map((element) => {
            const containers = containersOfElement(doc, element.id);
            return (
              <button
                type="button"
                className="qws-partition-linked__row qws-partition-linked__row--button"
                key={element.id}
                onClick={() => {
                  selectionActions.setElements([element.id]);
                  partitionUiActions.setFocus('element');
                }}
              >
                <span className="qws-partition-linked__type">
                  {ELEMENT_TYPE_LABELS[element.type]}
                </span>
                <span className="qws-partition-linked__name">{elementLabel(element)}</span>
                <span className="qws-partition-linked__meta">
                  {containers.length === 0
                    ? '未归档'
                    : containers
                        .map((container) => {
                          const parent = containerParentOf(doc, container);
                          return parent
                            ? `${parent.title} › ${container.title}（子）`
                            : container.title;
                        })
                        .join('、')}
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="批量操作">
        <Button
          block
          variant="primary"
          disabled={!currentContainer}
          onClick={() => associateElementsToCurrentContainer(elementIds)}
        >
          {currentContainer
            ? `把已选 ${elements.length} 个元素关联到「${currentContainer.title}」`
            : '先在结构树选中一个容器'}
        </Button>
        {containerIds.length > 0 && !currentContainer && (
          <p className="qws-partition-hint">选中的容器已不存在。</p>
        )}
        <p className="qws-partition-hint">
          取消关联请在容器检查器的关联列表里移除，或在单选元素时取消勾选。
        </p>
      </Section>

      <Section title="未归档">
        <p className="qws-partition-hint">
          已选元素中有 {unarchivedCount} 个没有被任何容器关联（A 口径）。
        </p>
      </Section>
    </div>
  );
}
