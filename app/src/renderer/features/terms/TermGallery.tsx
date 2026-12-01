/**
 * 词条图库视图（P3d，08 §4–§9）：
 * - 待归类 / 已归类分区 + 词条/文件名筛选 + 最近添加/文件名排序；
 * - 分页（每页 60，只渲染当前页）+ 缩略图懒加载/并发限流；
 * - 单张导入后归类弹层、多张进待归类；批量归同一词条；
 * - 大图弹层里按词条移除、删除原图；删除确认写引用数。
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  ImagePlus,
  Search,
  Trash2,
} from 'lucide-react';

import type { ImageLibraryItem } from '../../../shared/ipc';
import { requireTermGalleryApi } from '../../../shared/ipc';
import { termImageUrl } from '../../../shared/urls';
import {
  confirm,
  getQws,
  termActions,
  toast,
  useTerms,
} from '../../stores';
import { Button, Checkbox, Input, Modal, Select } from '../../ui';
import { GalleryThumb } from './GalleryThumb';
import { TermAssignDialog } from './TermAssignDialog';
import { useTermGallery } from './useTermGallery';
import { useTermKindCatalog } from './useTermKindCatalog';
import {
  buildGallerySections,
  filterGalleryTerms,
  galleryDeleteConfirmMessage,
  galleryTermFilterLabel,
  galleryTermImageCount,
  isGalleryOrphan,
  paginateGallerySections,
  planGalleryImport,
  toggleGallerySelection,
  type GalleryFilters,
  type GallerySortMode,
  type GalleryTermFilter,
} from './galleryModel';
import { resolveTermKind } from './termLogic';
import {
  importTermImageFiles,
  pickAndImportTermImages,
  type TermImageImportOutcome,
} from './termImageImport';
import './terms.css';

export interface TermGalleryProps {
  /** 非图片视图时仍挂载以保留筛选，但不渲染/加载。 */
  active: boolean;
  /** TermsPage 在词条改名/删除后 +1，触发 library 重新拉取。 */
  refreshToken?: number;
  onSelectTerm(termId: string): void;
}

interface AssignTarget {
  fileNames: string[];
  originalNames: Record<string, string>;
  mode: 'multi' | 'single';
  cancelToast: string | null;
}

function GalleryTermFilterControl({
  terms,
  filter,
  orphanCount,
  kindData,
  onChange,
}: {
  terms: ReturnType<typeof useTerms>;
  filter: GalleryTermFilter;
  orphanCount: number;
  kindData: ReturnType<typeof useTermKindCatalog>;
  onChange(next: GalleryTermFilter): void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const label = galleryTermFilterLabel(filter, terms);
  const results = filterGalleryTerms(terms, query, 60);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent): void => {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [open]);

  const choose = (next: GalleryTermFilter): void => {
    onChange(next);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={rootRef} className="qws-gallery__term-filter">
      <button
        type="button"
        className="qws-gallery__filter-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <div className="qws-gallery__filter-popover">
          <Input
            value={query}
            placeholder="搜索词条名称 / 别名"
            aria-label="搜索筛选词条"
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="button"
            className={`qws-gallery__filter-option${filter.scope === 'all' ? ' is-active' : ''}`}
            onClick={() => choose({ scope: 'all' })}
          >
            全部图片
          </button>
          <button
            type="button"
            className={`qws-gallery__filter-option${filter.scope === 'orphan' ? ' is-active' : ''}`}
            onClick={() => choose({ scope: 'orphan' })}
          >
            待归类{orphanCount > 0 ? `（${orphanCount}）` : ''}
          </button>
          <div className="qws-gallery__filter-terms" role="listbox" aria-label="词条">
            {terms.length === 0 ? (
              <div className="qws-gallery__filter-empty">还没有词条</div>
            ) : results.length === 0 ? (
              <div className="qws-gallery__filter-empty">没有匹配的词条</div>
            ) : (
              results.map((term) => {
                const kind = resolveTermKind(kindData.catalog, term.kind);
                return (
                  <button
                    key={term.id}
                    type="button"
                    role="option"
                    aria-selected={filter.scope === 'term' && filter.termId === term.id}
                    className={`qws-gallery__filter-option${
                      filter.scope === 'term' && filter.termId === term.id ? ' is-active' : ''
                    }`}
                    onClick={() => choose({ scope: 'term', termId: term.id })}
                  >
                    <span>{term.name}</span>
                    <span className="qws-gallery__filter-kind">{kind.label}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function LightboxImage({ item }: { item: ImageLibraryItem }) {
  const [failed, setFailed] = useState(false);
  if (item.missing || failed) {
    return (
      <div className="qws-gallery-lightbox__missing">
        <ImageOff size={40} aria-hidden="true" />
        <p>图片文件缺失：{item.originalName}</p>
        <p className="qws-gallery-lightbox__file">{item.fileName}</p>
      </div>
    );
  }
  return (
    <img
      className="qws-gallery-lightbox__img"
      src={termImageUrl(item.fileName)}
      alt={item.originalName}
      onError={() => setFailed(true)}
    />
  );
}

function GalleryLightbox({
  item,
  onClose,
  onRemoveReference,
  onAssign,
  onDelete,
}: {
  item: ImageLibraryItem | null;
  onClose(): void;
  onRemoveReference(fileName: string, termId: string): void;
  onAssign(fileName: string): void;
  onDelete(fileName: string): void;
}) {
  return (
    <Modal
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={item?.originalName ?? '图片'}
      width={860}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
          {item && !item.missing && (
            <>
              <Button variant="secondary" onClick={() => onAssign(item.fileName)}>
                归到词条…
              </Button>
              <Button variant="danger" onClick={() => onDelete(item.fileName)}>
                <Trash2 size={13} aria-hidden="true" />
                删除图片…
              </Button>
            </>
          )}
        </>
      }
    >
      {item && (
        <div className="qws-gallery-lightbox">
          <LightboxImage item={item} />
          <div className="qws-gallery-lightbox__meta">
            <div>
              文件名：<span className="qws-gallery-lightbox__file">{item.originalName}</span>
            </div>
            <div className="qws-gallery-lightbox__refs-title">归属词条</div>
            {item.references.length === 0 ? (
              <p className="qws-gallery-lightbox__empty">待归类</p>
            ) : (
              <ul className="qws-gallery-lightbox__refs">
                {item.references.map((reference) => (
                  <li key={reference.termId}>
                    <span>{reference.termName}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onRemoveReference(item.fileName, reference.termId)}
                    >
                      从该词条移除
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {item.missing && (
              <p className="qws-gallery-lightbox__empty">
                文件已不存在，只能移除词条里的记录。
              </p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function GalleryCard({
  item,
  selected,
  onToggle,
  onOpen,
  onSelectTerm,
}: {
  item: ImageLibraryItem;
  selected: boolean;
  onToggle(): void;
  onOpen(): void;
  onSelectTerm(termId: string): void;
}) {
  const references = item.references;
  const visible = references.slice(0, 3);
  const hidden = references.length - visible.length;
  const pending = isGalleryOrphan(item);

  return (
    <article
      className={`qws-gallery-card${item.missing ? ' is-missing' : ''}${
        selected ? ' is-selected' : ''
      }`}
    >
      <div className="qws-gallery-card__check">
        <Checkbox
          checked={selected}
          disabled={item.missing}
          onChange={onToggle}
          label={
            <span className="qws-visually-hidden">
              选择 {item.originalName}
            </span>
          }
        />
      </div>
      <button
        type="button"
        className="qws-gallery-card__thumb"
        title={`查看大图：${item.originalName}`}
        onClick={onOpen}
      >
        <GalleryThumb item={item} />
      </button>
      <div className="qws-gallery-card__name" title={item.originalName}>
        {item.originalName}
      </div>
      <div className="qws-gallery-card__refs">
        {pending ? (
          <span className="qws-gallery-card__pending">待归类</span>
        ) : (
          <>
            {visible.map((reference) => (
              <button
                key={reference.termId}
                type="button"
                className="qws-gallery-card__ref"
                title={`打开词条：${reference.termName}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectTerm(reference.termId);
                }}
              >
                {reference.termName}
              </button>
            ))}
            {hidden > 0 && (
              <span
                className="qws-gallery-card__more"
                title={references.map((reference) => reference.termName).join('、')}
              >
                +{hidden}
              </span>
            )}
          </>
        )}
      </div>
    </article>
  );
}

export function TermGallery({ active, refreshToken = 0, onSelectTerm }: TermGalleryProps) {
  const terms = useTerms();
  const kindData = useTermKindCatalog();
  const gallery = useTermGallery(active);
  const [termFilter, setTermFilter] = useState<GalleryTermFilter>({ scope: 'all' });
  const [fileNameQuery, setFileNameQuery] = useState('');
  const [sort, setSort] = useState<GallerySortMode>('recent');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [lightboxFileName, setLightboxFileName] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);
  const lastRefreshToken = useRef(refreshToken);

  const items = useMemo(() => gallery.data?.images ?? [], [gallery.data]);
  const filters = useMemo<GalleryFilters>(
    () => ({ term: termFilter, fileNameQuery, sort }),
    [termFilter, fileNameQuery, sort],
  );
  const sections = useMemo(() => buildGallerySections(items, filters), [items, filters]);
  const pageData = useMemo(() => paginateGallerySections(sections, page), [sections, page]);
  const orphanCount = useMemo(
    () => items.filter((item) => isGalleryOrphan(item)).length,
    [items],
  );
  const imageCountByTerm = useMemo(() => galleryTermImageCount(items), [items]);
  const lightboxItem = lightboxFileName
    ? items.find((item) => item.fileName === lightboxFileName) ?? null
    : null;
  const orphanSection = sections.find((section) => section.key === 'orphan');
  const allOrphansSelected = Boolean(
    orphanSection &&
      orphanSection.images.length > 0 &&
      orphanSection.images.every((item) => selected.has(item.fileName)),
  );

  useEffect(() => {
    if (page !== pageData.page) setPage(pageData.page);
  }, [page, pageData.page]);

  useEffect(() => {
    if (termFilter.scope === 'term' && terms.length > 0 && !terms.some((term) => term.id === termFilter.termId)) {
      setTermFilter({ scope: 'all' });
    }
  }, [terms, termFilter]);

  useEffect(() => {
    const available = new Set(items.map((item) => item.fileName));
    setSelected((previous) => {
      if (previous.size === 0) return previous;
      const next = new Set([...previous].filter((fileName) => available.has(fileName)));
      return next.size === previous.size ? previous : next;
    });
  }, [items]);

  useEffect(() => {
    if (lastRefreshToken.current === refreshToken) return;
    lastRefreshToken.current = refreshToken;
    if (active) void gallery.refresh();
  }, [refreshToken, active, gallery.refresh]);

  useEffect(() => {
    if (active) return;
    setAssignTarget(null);
    setLightboxFileName(null);
    setDragActive(false);
    setSelected(new Set());
  }, [active]);

  const processImport = useCallback(
    async (outcome: TermImageImportOutcome): Promise<void> => {
      for (const image of outcome.imported) {
        if (image.oversize) {
          toast(`「${image.originalName}」超过 20MB，已入库；会让备份变大。`, 'warning', 5000);
        }
      }
      if (outcome.errors.length > 0) toast(outcome.errors.join('\n'), 'error', 6000);

      const plan = planGalleryImport(outcome.imported);
      if (plan.mode === 'none') return;
      const refreshed = await gallery.refresh();
      if (plan.mode === 'multi') {
        toast(`已存入待归类（${plan.unique.length} 张）`, 'success', 4000);
        return;
      }
      const fileName = plan.unique[0].fileName;
      const current = refreshed?.images.find((item) => item.fileName === fileName);
      setAssignTarget({
        fileNames: [fileName],
        originalNames: plan.originalNames,
        mode: 'multi',
        cancelToast:
          current && current.references.length === 0 ? '已存入待归类' : null,
      });
    },
    [gallery.refresh],
  );

  const pickImages = async (): Promise<void> => {
    if (importing) return;
    setImporting(true);
    try {
      const outcome = await pickAndImportTermImages();
      await processImport(outcome);
    } catch (error) {
      toast(`图片入库失败：${error instanceof Error ? error.message : String(error)}`, 'error', 6000);
    } finally {
      setImporting(false);
    }
  };

  const onDrop = async (event: DragEvent<HTMLElement>): Promise<void> => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    if (importing) return;
    const transfer = event.dataTransfer;
    const entries = Array.from(transfer.items ?? []);
    const hasDirectory = entries.some((entry) => {
      try {
        return entry.webkitGetAsEntry?.()?.isDirectory === true;
      } catch {
        return false;
      }
    });
    if (hasDirectory) toast('只能拖图片文件', 'warning', 3000);
    const files = Array.from(transfer.files);
    if (files.length === 0) return;
    setImporting(true);
    try {
      const outcome = await importTermImageFiles(files);
      await processImport(outcome);
    } catch (error) {
      toast(`图片入库失败：${error instanceof Error ? error.message : String(error)}`, 'error', 6000);
    } finally {
      setImporting(false);
    }
  };

  const openAssign = (
    fileNames: string[],
    mode: 'multi' | 'single',
    cancelToast: string | null,
  ): void => {
    if (fileNames.length === 0) return;
    const originalNames: Record<string, string> = {};
    for (const item of items) {
      if (fileNames.includes(item.fileName)) originalNames[item.fileName] = item.originalName;
    }
    setAssignTarget({ fileNames, originalNames, mode, cancelToast });
  };

  const handleAssignConfirm = async (termIds: string[]): Promise<boolean> => {
    const target = assignTarget;
    if (!target || termIds.length === 0) return false;
    try {
      const result = await requireTermGalleryApi(getQws()).assignImages({
        fileNames: target.fileNames,
        termIds,
        originalNames: target.originalNames,
      });
      if (!result.ok) {
        toast(result.error.message, 'error', 6000);
        return false;
      }
      setSelected((previous) => {
        const next = new Set(previous);
        for (const fileName of target.fileNames) next.delete(fileName);
        return next;
      });
      setAssignTarget(null);
      await Promise.all([gallery.refresh(), termActions.load()]);
      toast(
        result.data.addedCount > 0
          ? `已归到 ${termIds.length} 个词条`
          : '所选词条已包含这些图片',
        'success',
        3000,
      );
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error', 6000);
      return false;
    }
  };

  const handleAssignOpenChange = (open: boolean): void => {
    if (open) return;
    const target = assignTarget;
    setAssignTarget(null);
    if (target?.cancelToast) toast(target.cancelToast, 'info', 3000);
  };

  const removeReference = async (fileName: string, termId: string): Promise<void> => {
    try {
      const result = await requireTermGalleryApi(getQws()).removeImage({ fileName, termId });
      if (!result.ok) {
        toast(result.error.message, 'error', 6000);
        return;
      }
      toast('已从该词条移除；原图没有被删除', 'success', 3000);
      setLightboxFileName(null);
      await Promise.all([gallery.refresh(), termActions.load()]);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error', 6000);
    }
  };

  const deleteFileNames = async (fileNames: string[]): Promise<void> => {
    if (fileNames.length === 0) return;
    const message = galleryDeleteConfirmMessage(items, fileNames);
    if (!message) return;
    const confirmed = await confirm({
      title: '删除图片',
      message,
      confirmLabel: '删除',
      cancelLabel: '取消',
      danger: true,
    });
    if (!confirmed) return;
    try {
      const result = await requireTermGalleryApi(getQws()).deleteImages({ fileNames });
      if (!result.ok) {
        toast(result.error.message, 'error', 6000);
        return;
      }
      if (result.data.failures.length > 0) {
        toast(
          `部分图片删除失败：${result.data.failures
            .map((failure) => `${failure.fileName}：${failure.message}`)
            .join('\n')}`,
          'error',
          7000,
        );
      }
      const successCount = result.data.deleted.length + result.data.missing.length;
      if (successCount > 0) toast(`已删除 ${successCount} 张图片`, 'success', 3000);
      setSelected((previous) => {
        const next = new Set(previous);
        for (const fileName of fileNames) next.delete(fileName);
        return next;
      });
      setLightboxFileName(null);
      await Promise.all([gallery.refresh(), termActions.load()]);
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error', 6000);
    }
  };

  const deleteSelected = async (): Promise<void> => {
    const fileNames = items
      .filter((item) => selected.has(item.fileName) && !item.missing)
      .map((item) => item.fileName);
    if (fileNames.length === 0) {
      toast('缺失文件只能移除记录，不能删除文件', 'warning', 4000);
      return;
    }
    await deleteFileNames(fileNames);
  };

  if (!active) {
    return <section className="qws-terms__gallery-pane is-hidden" aria-hidden="true" />;
  }

  const selectedCount = selected.size;
  const isEmptyLibrary = gallery.data !== null && items.length === 0;
  const noResults = gallery.data !== null && items.length > 0 && sections.length === 0;
  const loading = gallery.status === 'loading' && gallery.data === null;

  return (
    <section
      className={`qws-terms__gallery-pane qws-gallery${dragActive ? ' is-drag-active' : ''}`}
      aria-label="词条图库"
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setDragActive(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        event.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragActive(false);
      }}
      onDrop={(event) => void onDrop(event)}
    >
      <div className="qws-gallery__filters">
        <GalleryTermFilterControl
          terms={terms}
          filter={termFilter}
          orphanCount={orphanCount}
          kindData={kindData}
          onChange={(next) => {
            setPage(0);
            setTermFilter(next);
          }}
        />
        <div className="qws-gallery__file-search">
          <Search size={14} aria-hidden="true" />
          <Input
            value={fileNameQuery}
            placeholder="搜索原文件名"
            aria-label="搜索图片文件名"
            onChange={(event) => {
              setPage(0);
              setFileNameQuery(event.target.value);
            }}
          />
        </div>
        <label className="qws-gallery__sort">
          <span>排序</span>
          <Select
            value={sort}
            aria-label="图库排序"
            onChange={(event) => {
              setPage(0);
              setSort(event.target.value as GallerySortMode);
            }}
          >
            <option value="recent">最近添加</option>
            <option value="name">文件名</option>
          </Select>
        </label>
        <div className="qws-gallery__filters-spacer" />
        <span className="qws-gallery__count">
          共 {items.length} 张 · 待归类 {orphanCount}
        </span>
        <Button size="sm" variant="secondary" disabled={importing} onClick={() => void pickImages()}>
          <ImagePlus size={13} aria-hidden="true" />
          {importing ? '入库中…' : '添加图片'}
        </Button>
      </div>

      {gallery.status === 'error' && (
        <div className="qws-gallery__warning" role="status">
          <span>图库读取失败：{gallery.error ?? '未知错误'}</span>
          <Button size="sm" variant="ghost" onClick={() => void gallery.refresh()}>
            重试
          </Button>
        </div>
      )}

      {selectedCount > 0 && (
        <div className="qws-gallery__bulk">
          <span>已选 {selectedCount} 张</span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => openAssign([...selected], selectedCount === 1 ? 'multi' : 'single', null)}
          >
            归到词条…
          </Button>
          <Button size="sm" variant="danger" onClick={() => void deleteSelected()}>
            <Trash2 size={13} aria-hidden="true" />
            删除…
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            取消选择
          </Button>
        </div>
      )}

      {loading ? (
        <div className="qws-gallery__state">正在加载图片…</div>
      ) : gallery.status === 'error' && gallery.data === null ? (
        <div className="qws-gallery__state">
          <p>图库读取失败，请重试。</p>
          <Button size="sm" onClick={() => void gallery.refresh()}>
            重试
          </Button>
        </div>
      ) : isEmptyLibrary ? (
        <div className="qws-gallery__state">
          还没有图片。把图拖进来，或者从词条里加。
        </div>
      ) : noResults ? (
        <div className="qws-gallery__state">
          没有符合条件的图片。换个词条或清空搜索。
        </div>
      ) : (
        <>
          <div className="qws-gallery__scroll">
            {pageData.entries.map((entry, index) =>
              entry.type === 'header' ? (
                <div key={`${entry.key}-header-${index}`} className="qws-gallery__section-head">
                  <span>
                    {entry.title}（{entry.total}）
                  </span>
                  {entry.key === 'orphan' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const orphans = orphanSection?.images.map((item) => item.fileName) ?? [];
                        setSelected((previous) => {
                          const next = new Set(previous);
                          for (const fileName of orphans) {
                            if (allOrphansSelected) next.delete(fileName);
                            else next.add(fileName);
                          }
                          return next;
                        });
                      }}
                    >
                      {allOrphansSelected ? '取消全选待归类' : '全选待归类'}
                    </Button>
                  )}
                </div>
              ) : (
                <GalleryCard
                  key={`${entry.key}-${entry.image.fileName}`}
                  item={entry.image}
                  selected={selected.has(entry.image.fileName)}
                  onToggle={() =>
                    setSelected((previous) =>
                      toggleGallerySelection(previous, entry.image.fileName),
                    )
                  }
                  onOpen={() => setLightboxFileName(entry.image.fileName)}
                  onSelectTerm={onSelectTerm}
                />
              ),
            )}
          </div>
          {pageData.pageCount > 1 && (
            <div className="qws-gallery__pager">
              <Button
                size="sm"
                variant="secondary"
                disabled={pageData.page <= 0}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
              >
                <ChevronLeft size={13} aria-hidden="true" />
                上一页
              </Button>
              <span>
                第 {pageData.page + 1} / {pageData.pageCount} 页
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={pageData.page >= pageData.pageCount - 1}
                onClick={() =>
                  setPage((value) => Math.min(pageData.pageCount - 1, value + 1))
                }
              >
                下一页
                <ChevronRight size={13} aria-hidden="true" />
              </Button>
            </div>
          )}
        </>
      )}

      <TermAssignDialog
        open={assignTarget !== null}
        onOpenChange={handleAssignOpenChange}
        imageCount={assignTarget?.fileNames.length ?? 1}
        imageCountByTerm={imageCountByTerm}
        mode={assignTarget?.mode ?? 'multi'}
        onConfirm={handleAssignConfirm}
      />

      <GalleryLightbox
        item={lightboxItem}
        onClose={() => setLightboxFileName(null)}
        onRemoveReference={(fileName, termId) => void removeReference(fileName, termId)}
        onAssign={(fileName) => {
          setLightboxFileName(null);
          openAssign([fileName], 'multi', null);
        }}
        onDelete={(fileName) => void deleteFileNames([fileName])}
      />
    </section>
  );
}
