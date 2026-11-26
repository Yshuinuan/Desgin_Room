/**
 * 画布态右检查器（R10）：
 * - 无选中：角色概览（名字 / 出处 / 服装 · 动作 / 总进度 / 未归档）；
 * - 单选：按类型显示图片信息、文本样式、箭头标签与绑定、词条详情；
 * - 多选：数量 + 批量层级 / 删除；
 * - 所有元素都显示「被哪些容器关联」的反查结果。
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { MAX_IMAGE_BYTES, CONTAINER_COLORS } from '../../../shared/constants';
import {
  characterProgress,
  containersOfElement,
  unarchivedElements,
} from '../../../shared/domain';
import type { CanvasDoc, CanvasElement, TextColor, TextSize } from '../../../shared/types';
import { useCharacterDoc, useCharacterMeta } from '../../stores/characterStore';
import { useSelectionStore } from '../../stores/selectionStore';
import { useTerms } from '../../stores/termStore';
import { Button, Input, Tag, isImeEnter } from '../../ui';
import { TermDetailPanel } from '../terms/TermDetailPanel';
import { CanvasErrorBoundary } from './CanvasErrorBoundary';
import { canvasUiActions } from './canvasUi';
import {
  deleteElements,
  deleteSelection,
  layerOperation,
  setArrowColorIndex,
  setArrowLabel,
  setArrowStrokeWidth,
  setTextStyle,
  unbindArrowEndpoint,
} from './commands';
import {
  elementDisplayNameWithType,
  formatBytes,
  formatPoint,
  formatSize,
  textColorLabel,
  textSizeLabel,
  typeLabel,
} from './format';
import {
  ARROW_STROKE_PRESETS,
  normalizeArrowColorIndex,
  normalizeArrowStrokeWidth,
} from './geometry';
import { AiTools } from './AiTools';
import './canvas.css';

const TEXT_SIZES: TextSize[] = ['body', 'emphasis', 'annotation'];
const TEXT_COLORS: TextColor[] = ['default', 'accent', 'muted'];
const ARROW_STROKE_LABELS: Record<number, string> = { 1.5: '细', 2.5: '中', 4: '粗' };

export function CanvasInspector() {
  return (
    <CanvasErrorBoundary label="画布检查器">
      <CanvasInspectorInner />
    </CanvasErrorBoundary>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="qws-canvas-inspector__kv">
      <span className="qws-canvas-inspector__k">{label}</span>
      <span className="qws-canvas-inspector__v">{children}</span>
    </div>
  );
}

function Overview({ doc }: { doc: CanvasDoc }) {
  const meta = useCharacterMeta();
  const outfitCount = doc.categories.filter((category) => category.kind === 'outfit').length;
  const actionCount = doc.categories.filter((category) => category.kind === 'action').length;
  const progress = characterProgress(doc.categories);
  const unarchived = unarchivedElements(doc).length;

  return (
    <div className="qws-canvas-inspector">
      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__title">{meta?.name ?? '角色概览'}</div>
        <div className="qws-canvas-inspector__subtitle">{meta?.source.trim() || '原创'}</div>
      </div>
      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__section-title">拆解概览</div>
        <Row label="服装 / 动作">
          服装 {outfitCount} 套 · 动作 {actionCount} 个
        </Row>
        <Row label="总进度">{progress}%</Row>
        <Row label="未归档">
          {unarchived > 0 ? <Tag tone="warning">未归档 {unarchived}</Tag> : <Tag>全部已归档</Tag>}
        </Row>
        <Row label="元素总数">{doc.elements.length}</Row>
      </div>
      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__hint">
          在画布上单击元素查看详情；Shift+单击多选，空白处拖动框选，Ctrl+A 全选。
        </div>
      </div>
    </div>
  );
}

function ContainerLinks({ doc, element }: { doc: CanvasDoc; element: CanvasElement }) {
  const containers = containersOfElement(doc, element.id);
  const categoryName = new Map(doc.categories.map((category) => [category.id, category.name]));
  return (
    <div className="qws-canvas-inspector__section">
      <div className="qws-canvas-inspector__section-title">被哪些容器关联</div>
      {containers.length === 0 ? (
        <div>
          <Tag tone="warning">未归档</Tag>
          <span className="qws-canvas-inspector__hint"> 没有被任何容器关联</span>
        </div>
      ) : (
        <div className="qws-canvas-inspector__containers">
          {containers.map((container) => {
            const category = container.categoryId ? categoryName.get(container.categoryId) : null;
            return (
              <span key={container.id} className="qws-canvas-inspector__container">
                {category ? `${category} / ` : ''}
                {container.title}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ImageSection({ element }: { element: CanvasElement }) {
  if (element.type !== 'image') return null;
  const oversize = element.byteSize > MAX_IMAGE_BYTES;
  return (
    <div className="qws-canvas-inspector__section">
      <div className="qws-canvas-inspector__section-title">图片</div>
      <Row label="原文件名">{element.originalName || '—'}</Row>
      <Row label="像素尺寸">{formatSize(element.pixelWidth, element.pixelHeight)}</Row>
      <Row label="文件大小">
        {formatBytes(element.byteSize)}
        {oversize && <Tag tone="warning">超过 20MB</Tag>}
      </Row>
      <Row label="入库文件名">{element.fileName}</Row>
      <div className="qws-canvas-inspector__actions">
        <Button size="sm" onClick={() => canvasUiActions.openLightbox(element.id)}>
          查看原尺寸
        </Button>
      </div>
      <AiTools />
    </div>
  );
}

function TextSection({ element }: { element: CanvasElement }) {
  if (element.type !== 'text') return null;
  return (
    <div className="qws-canvas-inspector__section">
      <div className="qws-canvas-inspector__section-title">文本样式</div>

      <div className="qws-canvas-inspector__field">
        <span className="qws-canvas-inspector__k">字号</span>
        <div className="qws-canvas-inspector__segmented" role="group" aria-label="字号">
          {TEXT_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              className={`qws-canvas-inspector__segment${element.size === size ? ' is-active' : ''}`}
              aria-pressed={element.size === size}
              onClick={() => setTextStyle(element.id, { size })}
            >
              {textSizeLabel(size)}
            </button>
          ))}
        </div>
      </div>

      <div className="qws-canvas-inspector__field">
        <span className="qws-canvas-inspector__k">粗体</span>
        <Button
          size="sm"
          variant={element.bold ? 'primary' : 'secondary'}
          aria-pressed={element.bold}
          onClick={() => setTextStyle(element.id, { bold: !element.bold })}
        >
          {element.bold ? '已加粗' : '加粗'}
        </Button>
      </div>

      <div className="qws-canvas-inspector__field">
        <span className="qws-canvas-inspector__k">颜色</span>
        <div className="qws-canvas-inspector__segmented" role="group" aria-label="颜色">
          {TEXT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`qws-canvas-inspector__segment${
                element.color === color ? ' is-active' : ''
              }`}
              aria-pressed={element.color === color}
              onClick={() => setTextStyle(element.id, { color })}
            >
              {textColorLabel(color)}
            </button>
          ))}
        </div>
      </div>

      <div className="qws-canvas-inspector__section-title">内容</div>
      <div className="qws-canvas-inspector__text-preview">{element.text || '（空文本）'}</div>
      <div className="qws-canvas-inspector__actions">
        <Button size="sm" onClick={() => canvasUiActions.beginEditText(element.id)}>
          编辑文本
        </Button>
        <span className="qws-canvas-inspector__hint">双击画布上的文本也可以编辑</span>
      </div>
      <div className="qws-canvas-inspector__hint">
        尺寸：{formatSize(element.width, element.height)}；宽随内容、上限 520。
      </div>
    </div>
  );
}

function ArrowSection({ doc, element }: { doc: CanvasDoc; element: CanvasElement }) {
  const terms = useTerms();
  if (element.type !== 'arrow') return null;
  return <ArrowInner doc={doc} element={element} terms={terms} />;
}

function ArrowInner({
  doc,
  element,
  terms,
}: {
  doc: CanvasDoc;
  element: Extract<CanvasElement, { type: 'arrow' }>;
  terms: ReturnType<typeof useTerms>;
}) {
  const [label, setLabel] = useState(element.label);
  const cancelRef = useRef(false);
  useEffect(() => {
    setLabel(element.label);
  }, [element.id, element.label]);

  const commitLabel = (): void => {
    if (cancelRef.current) {
      cancelRef.current = false;
      return;
    }
    if (label !== element.label) setArrowLabel(element.id, label);
  };

  const startBound = element.startElementId
    ? doc.elements.find((item) => item.id === element.startElementId)
    : null;
  const endBound = element.endElementId
    ? doc.elements.find((item) => item.id === element.endElementId)
    : null;
  const strokeWidth = normalizeArrowStrokeWidth(element.strokeWidth);
  const colorIndex = normalizeArrowColorIndex(element.colorIndex);

  return (
    <div className="qws-canvas-inspector__section">
      <div className="qws-canvas-inspector__section-title">箭头</div>
      <div className="qws-canvas-inspector__field">
        <span className="qws-canvas-inspector__k">标签</span>
        <Input
          value={label}
          placeholder="一行说明（可空）"
          aria-label="箭头标签"
          onChange={(event) => setLabel(event.target.value)}
          onBlur={commitLabel}
          onKeyDown={(event) => {
            if (isImeEnter(event)) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              commitLabel();
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              cancelRef.current = true;
              setLabel(element.label);
              event.currentTarget.blur();
            }
          }}
        />
      </div>

      <div className="qws-canvas-inspector__field">
        <span className="qws-canvas-inspector__k">粗细</span>
        <div className="qws-canvas-inspector__segmented" role="group" aria-label="箭头粗细">
          {ARROW_STROKE_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`qws-canvas-inspector__segment${
                Math.abs(strokeWidth - preset) < 0.001 ? ' is-active' : ''
              }`}
              aria-pressed={Math.abs(strokeWidth - preset) < 0.001}
              onClick={() => setArrowStrokeWidth(element.id, preset)}
            >
              {ARROW_STROKE_LABELS[preset] ?? preset}
            </button>
          ))}
        </div>
      </div>

      <div className="qws-canvas-inspector__field">
        <span className="qws-canvas-inspector__k">颜色</span>
        <div className="qws-canvas-inspector__swatches" role="group" aria-label="箭头颜色">
          {CONTAINER_COLORS.map((color, index) => (
            <button
              key={color}
              type="button"
              className={`qws-canvas-inspector__swatch${
                colorIndex === index ? ' is-active' : ''
              }`}
              style={{ backgroundColor: color }}
              aria-label={`箭头颜色 ${index + 1}`}
              aria-pressed={colorIndex === index}
              title={`颜色 ${index + 1}`}
              onClick={() => setArrowColorIndex(element.id, index)}
            />
          ))}
        </div>
        <span className="qws-canvas-inspector__hint">颜色与粗细会随角色自动保存，可 Ctrl+Z 撤销。</span>
      </div>

      <div className="qws-canvas-inspector__subtitle">
        端点拖离元素超过 12 屏幕像素并松开即解除绑定；双击箭头可原地改标签。
      </div>

      <div className="qws-canvas-inspector__section-title">端点绑定</div>
      <div className="qws-canvas-inspector__arrow-binding">
        <span className="qws-canvas-inspector__k">起点</span>
        <span>
          {startBound
            ? elementDisplayNameWithType(startBound, terms)
            : element.startElementId
              ? '绑定对象缺失'
              : '未绑定'}
        </span>
        {element.startElementId !== null && (
          <Button size="sm" variant="ghost" onClick={() => unbindArrowEndpoint(element.id, 'start')}>
            解除
          </Button>
        )}
      </div>
      <div className="qws-canvas-inspector__arrow-binding">
        <span className="qws-canvas-inspector__k">终点</span>
        <span>
          {endBound
            ? elementDisplayNameWithType(endBound, terms)
            : element.endElementId
              ? '绑定对象缺失'
              : '未绑定'}
        </span>
        {element.endElementId !== null && (
          <Button size="sm" variant="ghost" onClick={() => unbindArrowEndpoint(element.id, 'end')}>
            解除
          </Button>
        )}
      </div>
      <Row label="端点坐标">
        {formatPoint(element.start)} → {formatPoint(element.end)}
      </Row>
    </div>
  );
}

function TermCardSection({ element }: { element: CanvasElement }) {
  if (element.type !== 'termCard') return null;
  return (
    <div className="qws-canvas-inspector__section">
      <div className="qws-canvas-inspector__section-title">词条卡</div>
      <TermDetailPanel termId={element.termId} />
    </div>
  );
}

function SelectedElement({ doc, element }: { doc: CanvasDoc; element: CanvasElement }) {
  return (
    <div className="qws-canvas-inspector">
      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__title">{typeLabel(element.type)}</div>
        <div className="qws-canvas-inspector__subtitle">
          位置 {formatPoint(element)} · 尺寸 {formatSize(element.width, element.height)} · z{' '}
          {element.z}
        </div>
      </div>

      <ImageSection element={element} />
      <TextSection element={element} />
      <ArrowSection doc={doc} element={element} />
      <TermCardSection element={element} />

      <ContainerLinks doc={doc} element={element} />

      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__section-title">操作</div>
        <div className="qws-canvas-inspector__actions">
          <Button size="sm" onClick={() => layerOperation('front')}>
            置顶
          </Button>
          <Button size="sm" onClick={() => layerOperation('up')}>
            上移一层
          </Button>
          <Button size="sm" onClick={() => layerOperation('down')}>
            下移一层
          </Button>
          <Button size="sm" onClick={() => layerOperation('back')}>
            置底
          </Button>
          <Button size="sm" variant="danger" onClick={() => deleteElements([element.id])}>
            删除
          </Button>
        </div>
      </div>
    </div>
  );
}

function MultiSelection({ doc, elements }: { doc: CanvasDoc; elements: CanvasElement[] }) {
  const terms = useTerms();
  return (
    <div className="qws-canvas-inspector">
      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__title">已选 {elements.length} 个元素</div>
        <div className="qws-canvas-inspector__hint">拖动整体移动；层级与删除作用于全部选中元素。</div>
      </div>

      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__section-title">选中内容</div>
        {elements.map((element) => (
          <div key={element.id} className="qws-canvas-inspector__kv">
            <span className="qws-canvas-inspector__k">{typeLabel(element.type)}</span>
            <span className="qws-canvas-inspector__v">
              {elementDisplayNameWithType(element, terms)}
            </span>
          </div>
        ))}
      </div>

      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__section-title">批量操作</div>
        <div className="qws-canvas-inspector__actions">
          <Button size="sm" onClick={() => layerOperation('front')}>
            置顶
          </Button>
          <Button size="sm" onClick={() => layerOperation('up')}>
            上移一层
          </Button>
          <Button size="sm" onClick={() => layerOperation('down')}>
            下移一层
          </Button>
          <Button size="sm" onClick={() => layerOperation('back')}>
            置底
          </Button>
          <Button size="sm" variant="danger" onClick={deleteSelection}>
            删除 {elements.length} 个
          </Button>
        </div>
      </div>

      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__section-title">容器关联</div>
        {elements.map((element) => {
          const containers = containersOfElement(doc, element.id);
          return (
            <div key={element.id} className="qws-canvas-inspector__kv">
              <span className="qws-canvas-inspector__k">{typeLabel(element.type)}</span>
              <span className="qws-canvas-inspector__v">
                {containers.length === 0
                  ? '未归档'
                  : containers.map((container) => container.title).join('、')}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CanvasInspectorInner() {
  const doc = useCharacterDoc();
  const selectedIds = useSelectionStore((state) => state.elementIds);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedElements = useMemo(
    () => (doc ? doc.elements.filter((element) => selectedSet.has(element.id)) : []),
    [doc, selectedSet],
  );

  if (!doc) {
    return <div className="qws-canvas-inspector__empty">正在加载画布…</div>;
  }

  if (selectedElements.length === 0) return <Overview doc={doc} />;
  if (selectedElements.length === 1) {
    return <SelectedElement doc={doc} element={selectedElements[0]} />;
  }
  return <MultiSelection doc={doc} elements={selectedElements} />;
}
