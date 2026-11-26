/**
 * 图片原尺寸查看层（R1）：双击图片打开，100% 显示，超出窗口可滚动 / 拖动，Esc 或点击空白关闭。
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff, X } from 'lucide-react';

import type { ImageElement } from '../../../shared/types';
import { characterImageUrl } from '../../../shared/urls';
import { formatBytes, formatSize } from './format';

export interface ImageLightboxProps {
  characterId: string;
  element: ImageElement;
  onClose(): void;
}

export function ImageLightbox({ characterId, element, onClose }: ImageLightboxProps) {
  const [fit, setFit] = useState(false);
  const [failed, setFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setFailed(false);
  }, [element.id, element.fileName]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  const width = element.pixelWidth > 0 ? element.pixelWidth : element.width;
  const height = element.pixelHeight > 0 ? element.pixelHeight : element.height;
  const url = element.fileName ? characterImageUrl(characterId, element.fileName) : null;

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const viewport = scrollRef.current;
    if (!viewport) return;
    dragRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
      moved: false,
    };
    viewport.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    const viewport = scrollRef.current;
    if (!drag || !viewport || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.clientX;
    const dy = event.clientY - drag.clientY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
    viewport.scrollLeft = drag.scrollLeft - dx;
    viewport.scrollTop = drag.scrollTop - dy;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    const viewport = scrollRef.current;
    if (!drag || !viewport || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (viewport.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
    if (!drag.moved && event.target === viewport) onClose();
  };

  return createPortal(
    <div
      className="qws-canvas-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`查看原图：${element.originalName || element.fileName}`}
    >
      <div className="qws-canvas-lightbox__toolbar">
        <span className="qws-canvas-lightbox__title">
          {element.originalName || element.fileName}
        </span>
        <span className="qws-canvas-lightbox__meta">
          {formatSize(width, height)} · {formatBytes(element.byteSize)}
        </span>
        <span className="qws-canvas-lightbox__spacer" />
        <button
          type="button"
          className={`qws-canvas-lightbox__button${fit ? '' : ' is-active'}`}
          aria-pressed={!fit}
          onClick={() => setFit(false)}
        >
          100%
        </button>
        <button
          type="button"
          className={`qws-canvas-lightbox__button${fit ? ' is-active' : ''}`}
          aria-pressed={fit}
          onClick={() => setFit(true)}
        >
          适应窗口
        </button>
        <button
          type="button"
          className="qws-canvas-lightbox__button"
          aria-label="关闭原图查看"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div
        ref={scrollRef}
        className="qws-canvas-lightbox__viewport"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {failed || !url ? (
          <div className="qws-canvas-lightbox__inner">
            <div className="qws-canvas-lightbox__missing">
              <ImageOff size={32} aria-hidden="true" />
              <span>图片文件缺失，无法按原尺寸查看</span>
              <span className="qws-canvas-lightbox__missing-name">
                {element.originalName || element.fileName}
              </span>
            </div>
          </div>
        ) : (
          <div className="qws-canvas-lightbox__inner">
            <img
              className="qws-canvas-lightbox__image"
              src={url}
              alt={element.originalName || element.fileName}
              draggable={false}
              style={
                fit
                  ? { maxWidth: 'calc(100vw - 64px)', maxHeight: 'calc(100vh - 136px)' }
                  : { width, height }
              }
              onError={() => setFailed(true)}
            />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
