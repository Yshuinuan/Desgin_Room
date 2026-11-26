/** 词条参考图（R5）：添加（选择 / 拖拽）、缩略图、大图预览、移除；缺失文件显示占位。 */

import { useRef, useState, type DragEvent } from 'react';
import { ImageOff, Plus, X } from 'lucide-react';

import type { TermReferenceImage } from '../../../shared/types';
import { termImageUrl } from '../../../shared/urls';
import { toast } from '../../stores';
import { Button, IconButton, Modal } from '../../ui';
import {
  importTermImageFiles,
  pickAndImportTermImages,
  type TermImageImportOutcome,
} from './termImageImport';

export interface TermImagesProps {
  images: TermReferenceImage[];
  onChange(images: TermReferenceImage[]): void;
  readOnly?: boolean;
  compact?: boolean;
}

function toReferenceImage(image: { fileName: string; originalName: string }): TermReferenceImage {
  return { fileName: image.fileName, originalName: image.originalName };
}

function handleOutcome(outcome: TermImageImportOutcome): TermReferenceImage[] {
  for (const imported of outcome.imported) {
    if (imported.oversize) {
      toast(`「${imported.originalName}」超过 20MB，已入库；会让备份变大。`, 'warning', 5000);
    }
  }
  if (outcome.errors.length > 0) {
    toast(outcome.errors.join('\n'), 'error', 6000);
  }
  return outcome.imported.map(toReferenceImage);
}

function ImagePlaceholder({ originalName }: { originalName: string }) {
  return (
    <div className="qws-term-image__missing" title={`图片文件缺失：${originalName}`}>
      <ImageOff size={18} aria-hidden="true" />
      <span>{originalName}</span>
    </div>
  );
}

function ImageThumb({
  image,
  readOnly,
  onRemove,
  onPreview,
}: {
  image: TermReferenceImage;
  readOnly: boolean;
  onRemove?: () => void;
  onPreview(): void;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <figure className="qws-term-image">
      <button
        type="button"
        className="qws-term-image__button"
        onClick={onPreview}
        title={`查看大图：${image.originalName}`}
      >
        {failed ? (
          <ImagePlaceholder originalName={image.originalName} />
        ) : (
          <img
            src={termImageUrl(image.fileName)}
            alt={image.originalName}
            loading="lazy"
            onError={() => setFailed(true)}
          />
        )}
      </button>
      <figcaption className="qws-term-image__name" title={image.originalName}>
        {image.originalName}
      </figcaption>
      {!readOnly && onRemove && (
        <IconButton
          className="qws-term-image__remove"
          size="sm"
          label={`移除参考图 ${image.originalName}`}
          onClick={onRemove}
        >
          <X size={12} />
        </IconButton>
      )}
    </figure>
  );
}

function ImagePreview({ image, onClose }: { image: TermReferenceImage | null; onClose(): void }) {
  return (
    <Modal
      open={image !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={image?.originalName ?? '参考图'}
      width={760}
    >
      {image && (
        <div className="qws-term-image-preview">
          <PreviewImage image={image} />
          <div className="qws-term-image-preview__meta">
            文件名：<span className="qws-term-image-preview__file">{image.fileName}</span>
          </div>
        </div>
      )}
    </Modal>
  );
}

function PreviewImage({ image }: { image: TermReferenceImage }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <div className="qws-term-image-preview__missing">
      <ImageOff size={32} aria-hidden="true" />
      <p>图片文件缺失：{image.originalName}</p>
      <p className="qws-term-image-preview__file">{image.fileName}</p>
    </div>
  ) : (
    <img
      className="qws-term-image-preview__img"
      src={termImageUrl(image.fileName)}
      alt={image.originalName}
      onError={() => setFailed(true)}
    />
  );
}

export function TermImages({ images, onChange, readOnly = false, compact = false }: TermImagesProps) {
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<TermReferenceImage | null>(null);
  const dragDepth = useRef(0);

  const appendImages = (added: TermReferenceImage[]): void => {
    if (added.length === 0) return;
    onChange([...images, ...added]);
  };

  const pickImages = async (): Promise<void> => {
    if (importing || readOnly) return;
    setImporting(true);
    try {
      const outcome = await pickAndImportTermImages();
      appendImages(handleOutcome(outcome));
    } catch (error) {
      toast(`参考图入库失败：${error instanceof Error ? error.message : String(error)}`, 'error', 6000);
    } finally {
      setImporting(false);
    }
  };

  const onDrop = async (event: DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    if (readOnly) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;
    setImporting(true);
    try {
      const outcome = await importTermImageFiles(files);
      appendImages(handleOutcome(outcome));
    } catch (error) {
      toast(`参考图入库失败：${error instanceof Error ? error.message : String(error)}`, 'error', 6000);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className={`qws-term-images${compact ? ' qws-term-images--compact' : ''}${
        dragActive ? ' is-drag-active' : ''
      }`}
      onDragEnter={(event) => {
        event.preventDefault();
        if (readOnly) return;
        dragDepth.current += 1;
        setDragActive(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (readOnly) return;
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        if (readOnly) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragActive(false);
      }}
      onDrop={(event) => void onDrop(event)}
    >
      <div className="qws-term-images__header">
        <span className="qws-term-images__title">参考图 {images.length > 0 ? `(${images.length})` : ''}</span>
        {!readOnly && (
          <Button size="sm" variant="secondary" disabled={importing} onClick={() => void pickImages()}>
            <Plus size={13} aria-hidden="true" />
            {importing ? '入库中…' : '添加参考图'}
          </Button>
        )}
      </div>

      {images.length === 0 ? (
        <div className="qws-term-images__empty">
          {readOnly
            ? '没有参考图'
            : importing
              ? '正在把图片拷贝进库…'
              : '拖拽图片到这里，或点「添加参考图」。支持 png / jpg / jpeg / webp / gif；超过 20MB 会提示但仍允许。'}
        </div>
      ) : (
        <div className="qws-term-images__grid">
          {images.map((image, index) => (
            <ImageThumb
              key={`${image.fileName}-${index}`}
              image={image}
              readOnly={readOnly}
              onPreview={() => setPreview(image)}
              onRemove={() => onChange(images.filter((_, itemIndex) => itemIndex !== index))}
            />
          ))}
        </div>
      )}

      <ImagePreview image={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
