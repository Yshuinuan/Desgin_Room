/**
 * 图库缩略图（08 R3/R7）：可见后才申请并发槽位加载；缩略图失败回退原图，
 * 原图也失败显示破图占位（不会无限重试）。
 */

import { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';

import type { ImageLibraryItem } from '../../../shared/ipc';
import { termImageUrl } from '../../../shared/urls';
import { acquireThumbnailSlot } from './thumbnailScheduler';

export interface GalleryThumbProps {
  item: ImageLibraryItem;
  onOpen?(): void;
}

export function GalleryThumb({ item, onOpen }: GalleryThumbProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const [visible, setVisible] = useState(false);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [originalFailed, setOriginalFailed] = useState(false);

  const useThumb = Boolean(item.thumbnailUrl) && !thumbFailed;
  const src = item.missing || originalFailed
    ? null
    : useThumb
      ? item.thumbnailUrl
      : termImageUrl(item.fileName);

  useEffect(() => {
    if (item.missing) return;
    const node = wrapperRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [item.missing]);

  useEffect(() => {
    if (!visible || !src) return;
    let cancelled = false;
    const release = acquireThumbnailSlot(() => {
      if (!cancelled) setShouldLoad(true);
    });
    releaseRef.current = release;
    return () => {
      cancelled = true;
      releaseRef.current?.();
      releaseRef.current = null;
    };
  }, [visible, src]);

  const finish = (): void => {
    releaseRef.current?.();
    releaseRef.current = null;
  };

  const onError = (): void => {
    finish();
    setLoaded(false);
    if (useThumb) {
      setThumbFailed(true);
      return;
    }
    setOriginalFailed(true);
  };

  return (
    <div
      ref={wrapperRef}
      className={`qws-gallery-thumb${item.missing ? ' is-missing' : ''}${
        loaded ? ' is-loaded' : ''
      }`}
    >
      {!src ? (
        <div className="qws-gallery-thumb__placeholder" title={`图片文件缺失：${item.originalName}`}>
          <ImageOff size={22} aria-hidden="true" />
          <span>{item.originalName}</span>
        </div>
      ) : shouldLoad ? (
        <img
          src={src}
          alt={item.originalName}
          loading="lazy"
          draggable={false}
          onLoad={() => {
            finish();
            setLoaded(true);
          }}
          onError={onError}
          onClick={onOpen}
        />
      ) : (
        <div className="qws-gallery-thumb__pending" aria-hidden="true" />
      )}
    </div>
  );
}
