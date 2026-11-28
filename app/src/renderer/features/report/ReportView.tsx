/** 报告页主体（任务书 R2、R9、R10）：760 窄栏预览、章/节拖拽排序、导出与复制。 */

import { useEffect, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Copy,
  Download,
  GripVertical,
  ImageOff,
  Redo2,
  Undo2,
} from 'lucide-react';

import { characterImageUrl } from '../../../shared/urls';
import type { CharacterMeta } from '../../../shared/types';
import {
  characterActions,
  toast,
  useCanRedo,
  useCanUndo,
  useSaveStatus,
} from '../../stores';
import { Button, IconButton } from '../../ui';
import {
  commitChapterReorder,
  commitSectionReorder,
  copyReportMarkdown,
  exportReport,
} from './reportActions';
import { formatReportDateTime } from './reportMarkdown';
import type {
  ReportChapter,
  ReportImage,
  ReportModel,
  ReportSection,
  ReportSectionContent,
  ReportSubsection,
} from './reportModel';
import {
  EMPTY_SECTION_HINT,
  EMPTY_SUBSECTION_HINT,
  NO_CHAPTER_HINT,
  UNARCHIVED_TITLE,
  chapterChecklistText,
  unarchivedCountText,
  unassignedContainerText,
} from './reportModel';
import type { DropPosition } from './reportOrder';

export interface ReportViewProps {
  characterId: string;
  meta: CharacterMeta;
  report: ReportModel;
  generatedAt: Date;
  dataVersion: number;
  /** 词条库读取失败时的可读提示；成功为 null。 */
  termError: string | null;
  onRetryTerms: () => void;
}

type DragState =
  | { kind: 'chapter'; id: string }
  | { kind: 'section'; id: string; categoryId: string };

interface DropTarget {
  kind: 'chapter' | 'section';
  id: string;
  position: DropPosition;
}

type BusyAction = 'copy' | 'export' | null;

function dropPosition(event: DragEvent<HTMLElement>): DropPosition {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function saveStateLabel(saveState: string): string {
  switch (saveState) {
    case 'dirty':
      return '未保存';
    case 'saving':
      return '保存中…';
    case 'saved':
      return '已保存';
    case 'error':
      return '保存失败';
    default:
      return '';
  }
}

export function ReportView({
  characterId,
  meta,
  report,
  generatedAt,
  dataVersion,
  termError,
  onRetryTerms,
}: ReportViewProps) {
  const navigate = useNavigate();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const { saveState, saveError } = useSaveStatus();

  const [drag, setDrag] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    setFailedImages(new Set());
  }, [characterId]);

  // Esc 取消拖拽（拖出窗口由 dragend 取消）。
  useEffect(() => {
    if (!drag) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setDrag(null);
      setDropTarget(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drag]);

  const endDrag = (): void => {
    setDrag(null);
    setDropTarget(null);
  };

  const beginDrag = (event: DragEvent<HTMLElement>, state: DragState): void => {
    setDrag(state);
    setDropTarget(null);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', state.id);
  };

  const handleChapterDragOver = (
    event: DragEvent<HTMLElement>,
    chapter: ReportChapter,
  ): void => {
    if (!drag || drag.kind !== 'chapter' || drag.id === chapter.categoryId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const position = dropPosition(event);
    setDropTarget((previous) =>
      previous &&
      previous.kind === 'chapter' &&
      previous.id === chapter.categoryId &&
      previous.position === position
        ? previous
        : { kind: 'chapter', id: chapter.categoryId, position },
    );
  };

  const handleChapterDrop = (event: DragEvent<HTMLElement>, chapter: ReportChapter): void => {
    event.preventDefault();
    const current = drag;
    const position = dropPosition(event);
    endDrag();
    if (!current || current.kind !== 'chapter' || current.id === chapter.categoryId) return;
    try {
      commitChapterReorder(current.id, chapter.categoryId, position);
    } catch (error) {
      toast(`调整章顺序失败：${errorMessage(error)}`, 'error', 5000);
    }
  };

  const handleSectionDragOver = (
    event: DragEvent<HTMLElement>,
    chapter: ReportChapter,
    section: ReportSection,
  ): void => {
    if (
      !drag ||
      drag.kind !== 'section' ||
      drag.categoryId !== chapter.categoryId ||
      drag.id === section.containerId
    ) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const position = dropPosition(event);
    setDropTarget((previous) =>
      previous &&
      previous.kind === 'section' &&
      previous.id === section.containerId &&
      previous.position === position
        ? previous
        : { kind: 'section', id: section.containerId, position },
    );
  };

  const handleSectionDrop = (
    event: DragEvent<HTMLElement>,
    chapter: ReportChapter,
    section: ReportSection,
  ): void => {
    event.preventDefault();
    const current = drag;
    const position = dropPosition(event);
    endDrag();
    if (
      !current ||
      current.kind !== 'section' ||
      current.categoryId !== chapter.categoryId ||
      current.id === section.containerId
    ) {
      return;
    }
    try {
      commitSectionReorder(chapter.categoryId, current.id, section.containerId, position);
    } catch (error) {
      toast(`调整节顺序失败：${errorMessage(error)}`, 'error', 5000);
    }
  };

  const markImageFailed = (elementId: string): void => {
    setFailedImages((previous) => {
      if (previous.has(elementId)) return previous;
      const next = new Set(previous);
      next.add(elementId);
      return next;
    });
  };

  const goBack = async (): Promise<void> => {
    const saved = await characterActions.forceSave();
    if (!saved) {
      toast('保存失败，已取消返回；请先重试保存，避免顺序丢失', 'error', 6000);
      return;
    }
    navigate(`/character/${characterId}/workspace`);
  };

  const undo = (): void => {
    characterActions.undo();
    void characterActions.forceSave();
  };

  const redo = (): void => {
    characterActions.redo();
    void characterActions.forceSave();
  };

  const retrySave = async (): Promise<void> => {
    const saved = await characterActions.retrySave();
    toast(saved ? '已保存' : '重试保存仍然失败，请检查数据目录是否可写', saved ? 'success' : 'error', 5000);
  };

  const copyMarkdown = async (): Promise<void> => {
    if (busy) return;
    setBusy('copy');
    try {
      const outcome = await copyReportMarkdown({
        characterId,
        report,
        generatedAt,
        dataVersion,
      });
      if (outcome.ok) toast('Markdown 已复制到剪贴板', 'success');
      else toast(`复制失败：${outcome.message ?? '未知原因'}`, 'error', 5000);
    } finally {
      setBusy(null);
    }
  };

  const exportMarkdown = async (): Promise<void> => {
    if (busy) return;
    setBusy('export');
    try {
      const outcome = await exportReport({
        characterId,
        characterName: meta.name,
        report,
        generatedAt,
        dataVersion,
      });
      if (outcome.status === 'error') {
        toast(`导出失败：${outcome.message}`, 'error', 6000);
      } else if (outcome.status === 'success') {
        toast(`已导出：${outcome.path}`, 'success', 6000);
        if (outcome.missingImages.length > 0) {
          toast(
            `有 ${outcome.missingImages.length} 张图片缺失，已在报告中留占位`,
            'warning',
            6000,
          );
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const headerInfo: Array<{ label: string; value: string }> = [];
  headerInfo.push({ label: '品类', value: report.header.kindName });
  if (report.header.source) headerInfo.push({ label: '出处', value: report.header.source });
  if (report.header.tags.length > 0) {
    headerInfo.push({ label: '标签', value: report.header.tags.join(' / ') });
  }
  if (report.header.summary) headerInfo.push({ label: '一句话', value: report.header.summary });
  const statsText =
    report.header.kindId === 'character'
      ? `服装 ${report.header.outfitCount} 套 · 动作 ${report.header.actionCount} 个 / 图片 ${report.header.imageCount} 张`
      : `类别 ${report.header.categoryCount} 个 / 图片 ${report.header.imageCount} 张`;
  const unassignedText = unassignedContainerText(report.unassignedContainerCount);
  const saveLabel = saveStateLabel(saveState);

  return (
    <div className={`qws-report${drag ? ' is-dragging' : ''}`}>
      <header className="qws-report__bar">
        <div className="qws-report__bar-group">
          <Button variant="ghost" size="sm" onClick={() => void goBack()}>
            <ArrowLeft size={14} aria-hidden="true" />
            返回工作台
          </Button>
          <div className="qws-report__bar-divider" />
          <IconButton label="撤销（Ctrl+Z）" disabled={!canUndo} onClick={undo}>
            <Undo2 size={16} />
          </IconButton>
          <IconButton label="重做（Ctrl+Shift+Z）" disabled={!canRedo} onClick={redo}>
            <Redo2 size={16} />
          </IconButton>
          {saveLabel && (
            <span
              className={`qws-report__save qws-report__save--${saveState}`}
              data-qws-save-state={saveState}
              title={saveError ?? undefined}
            >
              {saveLabel}
            </span>
          )}
          {saveState === 'error' && (
            <button type="button" className="qws-report__retry" onClick={() => void retrySave()}>
              重试保存
            </button>
          )}
        </div>

        <div className="qws-report__bar-group qws-report__bar-group--right">
          <span className="qws-report__drag-hint" title="拖动章标题调整章序，拖动顶层节标题调整本章内节序；子小节只读，排序去划分结构树；按 Esc 取消">
            <GripVertical size={12} aria-hidden="true" />
            拖动章 / 顶层节调整顺序
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copyMarkdown()}
            disabled={busy !== null}
          >
            <Copy size={14} aria-hidden="true" />
            {busy === 'copy' ? '复制中…' : '复制 Markdown'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void exportMarkdown()}
            disabled={busy !== null}
          >
            <Download size={14} aria-hidden="true" />
            {busy === 'export' ? '导出中…' : '导出 Markdown'}
          </Button>
        </div>
      </header>

      <div className="qws-report__body">
        <article className="qws-report__paper" aria-label={`${report.header.name} 的结构报告`}>
          <header className="qws-report__header">
            <h1 className="qws-report__title">{report.header.name} · 结构报告</h1>
            {headerInfo.length > 0 && (
              <ul className="qws-report__meta">
                {headerInfo.map((item) => (
                  <li key={item.label}>
                    <span className="qws-report__meta-label">{item.label}：</span>
                    {item.value}
                  </li>
                ))}
              </ul>
            )}
            <p className="qws-report__stats">{statsText}</p>
          </header>

          {termError && (
            <div className="qws-report__banner" role="alert">
              <span>词条库读取失败：{termError}；涉及词条暂显示占位名称。</span>
              <Button variant="ghost" size="sm" onClick={onRetryTerms}>
                重试
              </Button>
            </div>
          )}

          {report.chapters.length === 0 && (
            <section className="qws-report__empty-chapters" aria-label="报告空状态">
              <p className="qws-report__empty-title">{NO_CHAPTER_HINT}</p>
              {report.isEmpty && (
                <p className="qws-report__empty-description">
                  画布上还没有元素；报告会随着你的拆解自动长出来。
                </p>
              )}
              <Button variant="secondary" size="sm" onClick={() => void goBack()}>
                返回工作台
              </Button>
            </section>
          )}

          {report.chapters.map((chapter) => {
            const chapterDropClass =
              dropTarget?.kind === 'chapter' && dropTarget.id === chapter.categoryId
                ? ` is-drop-${dropTarget.position}`
                : '';
            return (
              <section
                key={chapter.categoryId}
                className="qws-report__chapter"
                aria-label={`第 ${chapter.number} 章 ${chapter.title}`}
              >
                <header
                  className={`qws-report__chapter-head${chapterDropClass}`}
                  draggable
                  title="拖动调整章顺序"
                  onDragStart={(event) =>
                    beginDrag(event, { kind: 'chapter', id: chapter.categoryId })
                  }
                  onDragEnd={endDrag}
                  onDragOver={(event) => handleChapterDragOver(event, chapter)}
                  onDrop={(event) => handleChapterDrop(event, chapter)}
                >
                  <span className="qws-report__chapter-no">
                    {String(chapter.number).padStart(2, '0')}
                  </span>
                  <div className="qws-report__chapter-main">
                    <div className="qws-report__chapter-title-row">
                      <h2 className="qws-report__chapter-title">{chapter.title}</h2>
                      <span className="qws-report__kind">{chapter.kindLabel}</span>
                    </div>
                    <div className="qws-report__chapter-progress">
                      <span className="qws-report__progress-text">
                        拆解 {chapter.progress.checked}/{chapter.progress.total}
                      </span>
                      <span className="qws-report__progress-track" aria-hidden="true">
                        <span
                          className="qws-report__progress-fill"
                          style={{ width: `${chapter.progress.percent}%` }}
                        />
                      </span>
                    </div>
                  </div>
                  <GripVertical className="qws-report__grip" size={16} aria-hidden="true" />
                </header>

                <div className="qws-report__sections">
                  {chapter.sections.length === 0 && (
                    <p className="qws-report__empty-section">本章还没有容器。</p>
                  )}
                  {chapter.sections.map((section) => {
                    const sectionDropClass =
                      dropTarget?.kind === 'section' && dropTarget.id === section.containerId
                        ? ` is-drop-${dropTarget.position}`
                        : '';
                    return (
                      <section
                        key={section.containerId}
                        className="qws-report__section"
                        aria-label={`${section.number} ${section.title}`}
                      >
                        <header
                          className={`qws-report__section-head${sectionDropClass}`}
                          draggable
                          title="拖动调整本节顺序（仅本章内）"
                          onDragStart={(event) =>
                            beginDrag(event, {
                              kind: 'section',
                              id: section.containerId,
                              categoryId: chapter.categoryId,
                            })
                          }
                          onDragEnd={endDrag}
                          onDragOver={(event) =>
                            handleSectionDragOver(event, chapter, section)
                          }
                          onDrop={(event) => handleSectionDrop(event, chapter, section)}
                        >
                          <span className="qws-report__section-no">{section.number}</span>
                          <h3 className="qws-report__section-title">{section.title}</h3>
                          <GripVertical
                            className="qws-report__grip"
                            size={14}
                            aria-hidden="true"
                          />
                        </header>

                        <ReportSectionBody
                          section={section}
                          characterId={characterId}
                          failedImages={failedImages}
                          onImageError={markImageFailed}
                          emptyText={section.isEmpty ? EMPTY_SECTION_HINT : null}
                        />

                        {section.subsections.length > 0 && (
                          <div className="qws-report__subsections">
                            {section.subsections.map((subsection) => (
                              <ReportSubsectionBlock
                                key={subsection.containerId}
                                subsection={subsection}
                                characterId={characterId}
                                failedImages={failedImages}
                                onImageError={markImageFailed}
                              />
                            ))}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>

                <p
                  className={`qws-report__chapter-status${
                    chapter.done ? ' is-done' : ' is-open'
                  }`}
                >
                  {chapterChecklistText(chapter)}
                </p>
              </section>
            );
          })}

          {report.unarchived && (
            <section className="qws-report__unarchived" aria-label={UNARCHIVED_TITLE}>
              <h2 className="qws-report__unarchived-title">{UNARCHIVED_TITLE}</h2>
              <p className="qws-report__unarchived-hint">
                没有关联任何容器的元素，共 {report.unarchived.count} 个。
              </p>
              <p className="qws-report__unarchived-counts">
                {unarchivedCountText(report.unarchived.counts)}
              </p>
              {report.unarchived.imageNames.length > 0 && (
                <p className="qws-report__unarchived-images">
                  图片原文件名：{report.unarchived.imageNames.join('、')}
                </p>
              )}
            </section>
          )}

          {unassignedText && <p className="qws-report__unassigned">{unassignedText}</p>}

          <footer className="qws-report__footer">
            <span>生成时间：{formatReportDateTime(generatedAt)}</span>
            <span>数据版本：{dataVersion}</span>
          </footer>
        </article>
      </div>
    </div>
  );
}

interface ReportSectionBodyProps {
  section: ReportSectionContent;
  characterId: string;
  failedImages: ReadonlySet<string>;
  onImageError: (elementId: string) => void;
  /** 空提示；父节有子小节时传 null，避免误报「本节还没有内容」。 */
  emptyText: string | null;
}

/** 节 / 小节的直属内容（备注 → 图片 → 文字 → 标注 → 涉及词条 → 空提示）。 */
function ReportSectionBody({
  section,
  characterId,
  failedImages,
  onImageError,
  emptyText,
}: ReportSectionBodyProps) {
  return (
    <>
      {section.note && <blockquote className="qws-report__note">{section.note}</blockquote>}

      {section.images.length > 0 && (
        <div className="qws-report__images">
          {section.images.map((image) => (
            <ReportImageFigure
              key={image.elementId}
              image={image}
              characterId={characterId}
              failed={failedImages.has(image.elementId)}
              onError={() => onImageError(image.elementId)}
            />
          ))}
        </div>
      )}

      {section.texts.length > 0 && (
        <div className="qws-report__texts">
          {section.texts.map((text) => (
            <p key={text.elementId} className="qws-report__text">
              {text.text}
            </p>
          ))}
        </div>
      )}

      {section.arrows.length > 0 && (
        <ul className="qws-report__annotations">
          {section.arrows.map((arrow) => (
            <li key={arrow.elementId}>{arrow.text}</li>
          ))}
        </ul>
      )}

      {section.terms.length > 0 && (
        <div className="qws-report__terms">
          <span className="qws-report__terms-label">涉及词条</span>
          {section.terms.map((term) => (
            <span
              key={term.termId}
              className={`qws-report__term-chip${term.missing ? ' is-missing' : ''}`}
              title={term.missing ? '词条库未加载或词条已删除' : term.name}
            >
              {term.name}
            </span>
          ))}
        </div>
      )}

      {emptyText && <p className="qws-report__empty-section">{emptyText}</p>}
    </>
  );
}

interface ReportSubsectionBlockProps {
  subsection: ReportSubsection;
  characterId: string;
  failedImages: ReadonlySet<string>;
  onImageError: (elementId: string) => void;
}

/** 子容器小节（07 §5）：只读展示，不在报告页拖拽，排序在 P2d 结构树。 */
function ReportSubsectionBlock({
  subsection,
  characterId,
  failedImages,
  onImageError,
}: ReportSubsectionBlockProps) {
  return (
    <section
      className="qws-report__subsection"
      aria-label={`${subsection.number} ${subsection.title}`}
    >
      <header className="qws-report__subsection-head">
        <span className="qws-report__subsection-no">{subsection.number}</span>
        <h4 className="qws-report__subsection-title">{subsection.title}</h4>
      </header>
      <ReportSectionBody
        section={subsection}
        characterId={characterId}
        failedImages={failedImages}
        onImageError={onImageError}
        emptyText={subsection.isEmpty ? EMPTY_SUBSECTION_HINT : null}
      />
    </section>
  );
}

interface ReportImageFigureProps {
  image: ReportImage;
  characterId: string;
  failed: boolean;
  onError: () => void;
}

function ReportImageFigure({ image, characterId, failed, onError }: ReportImageFigureProps) {
  return (
    <figure className="qws-report__figure">
      <div className="qws-report__image-wrap">
        {failed ? (
          <div className="qws-report__image-missing">
            <ImageOff size={18} aria-hidden="true" />
            <span>[图片缺失：{image.displayName}]</span>
          </div>
        ) : (
          <>
            <img
              className="qws-report__image"
              src={characterImageUrl(characterId, image.fileName)}
              alt={`图 ${image.number} · ${image.displayName}`}
              loading="lazy"
              onError={onError}
            />
            <span className="qws-report__image-badge">图 {image.number}</span>
          </>
        )}
      </div>
      <figcaption className="qws-report__caption">
        图 {image.number} · {image.displayName}
      </figcaption>
    </figure>
  );
}
