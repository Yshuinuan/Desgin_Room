import { useEffect, useRef, useState } from 'react';

import { useCharacterDoc } from '../../stores/characterStore';
import { useViewportStore, viewportActions } from '../../stores/viewportStore';
import { useWorkspaceModeStore } from '../../stores/workspaceModeStore';
import { ElementLayer } from '../canvas/ElementLayer';
import { ContainerLayer } from '../partition/ContainerLayer';
import { PartitionOverlay } from '../partition/PartitionOverlay';

/**
 * 画布宿主（R13）：
 * - 视口缩放 10%–400%，滚轮以指针为中心；空格 + 拖动 / 中键拖动平移。
 * - 渲染顺序固定：ContainerLayer → ElementLayer → PartitionOverlay，三层都收当前 mode。
 * - 世界层是零尺寸的绝对定位容器；P1/P2 的元素请用 `position:absolute; left/top = 画布坐标` 渲染。
 * - 网格与「显示全部」的包围盒计算都基于画布坐标，与视口无关。
 */
export function CanvasHost() {
  const hostRef = useRef<HTMLDivElement>(null);
  const containerLayerRef = useRef<HTMLDivElement>(null);
  const elementLayerRef = useRef<HTMLDivElement>(null);
  const spacePressedRef = useRef(false);
  const mode = useWorkspaceModeStore((state) => state.mode);
  const scale = useViewportStore((state) => state.scale);
  const offsetX = useViewportStore((state) => state.x);
  const offsetY = useViewportStore((state) => state.y);
  const doc = useCharacterDoc();
  const [isPanning, setIsPanning] = useState(false);
  const [hasLayerContent, setHasLayerContent] = useState(false);

  /* 登记视口矩形，供坐标互转 / fitTo / centerOn 使用 */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = (): void => {
      const rect = host.getBoundingClientRect();
      viewportActions.setHostRect({
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, []);

  /* 滚轮缩放 */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const intensity = event.ctrlKey ? 0.01 : 0.0015;
      const factor = Math.exp(-event.deltaY * intensity);
      viewportActions.zoomAt({ x: event.clientX, y: event.clientY }, factor);
    };
    host.addEventListener('wheel', handleWheel, { passive: false });
    return () => host.removeEventListener('wheel', handleWheel);
  }, []);

  /* 空格 + 拖动 / 中键拖动平移 */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let pan: { pointerId: number; lastX: number; lastY: number } | null = null;

    const handlePointerDown = (event: PointerEvent): void => {
      const spacePan = event.button === 0 && spacePressedRef.current;
      if (!(event.button === 1 || spacePan)) return;
      event.preventDefault();
      event.stopPropagation();
      host.setPointerCapture(event.pointerId);
      pan = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
      setIsPanning(true);
    };
    const handlePointerMove = (event: PointerEvent): void => {
      if (!pan || event.pointerId !== pan.pointerId) return;
      viewportActions.panBy(event.clientX - pan.lastX, event.clientY - pan.lastY);
      pan.lastX = event.clientX;
      pan.lastY = event.clientY;
    };
    const endPan = (event: PointerEvent): void => {
      if (!pan || event.pointerId !== pan.pointerId) return;
      pan = null;
      setIsPanning(false);
      if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
    };

    host.addEventListener('pointerdown', handlePointerDown, true);
    host.addEventListener('pointermove', handlePointerMove);
    host.addEventListener('pointerup', endPan);
    host.addEventListener('pointercancel', endPan);
    return () => {
      host.removeEventListener('pointerdown', handlePointerDown, true);
      host.removeEventListener('pointermove', handlePointerMove);
      host.removeEventListener('pointerup', endPan);
      host.removeEventListener('pointercancel', endPan);
    };
  }, []);

  /* 空格键状态（输入框 / 按钮里按空格不算平移，避免抢键盘激活） */
  useEffect(() => {
    const isInteractiveTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        tag === 'A'
      ) {
        return true;
      }
      if (target.isContentEditable) return true;
      return target.closest('[role="button"], [role="tab"], [role="menuitem"]') !== null;
    };
    const setSpace = (value: boolean): void => {
      spacePressedRef.current = value;
      hostRef.current?.classList.toggle('is-space-pan', value);
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || isInteractiveTarget(event.target)) return;
      setSpace(true);
      event.preventDefault();
    };
    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.code !== 'Space') return;
      setSpace(false);
    };
    const handleBlur = (): void => setSpace(false);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  /* 占位层是否已经有内容：P1/P2 接入后提示自动消失 */
  useEffect(() => {
    const layers = [containerLayerRef.current, elementLayerRef.current].filter(
      (layer): layer is HTMLDivElement => layer !== null,
    );
    if (layers.length === 0) return;
    const update = (): void => {
      setHasLayerContent(layers.some((layer) => layer.childElementCount > 0));
    };
    update();
    const observer = new MutationObserver(update);
    for (const layer of layers) observer.observe(layer, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [mode]);

  const baseStep = 24 * scale;
  const gridStep = baseStep >= 6 ? baseStep : baseStep * 5;
  const gridStyle = {
    backgroundSize: `${gridStep}px ${gridStep}px, ${gridStep}px ${gridStep}px`,
    backgroundPosition: `${offsetX}px ${offsetY}px, ${offsetX}px ${offsetY}px`,
  };

  const showHint = !hasLayerContent;

  return (
    <div
      ref={hostRef}
      className={`qws-canvas-host${isPanning ? ' is-panning' : ''}`}
      data-mode={mode}
    >
      <div className="qws-canvas-host__grid" style={gridStyle} aria-hidden="true" />
      <div
        className="qws-canvas-host__world"
        style={{ transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})` }}
      >
        <div ref={containerLayerRef} className="qws-canvas-host__layer" data-layer="containers">
          <ContainerLayer mode={mode} />
        </div>
        <div ref={elementLayerRef} className="qws-canvas-host__layer" data-layer="elements">
          <ElementLayer mode={mode} />
        </div>
        <div className="qws-canvas-host__layer" data-layer="overlay">
          <PartitionOverlay mode={mode} />
        </div>
      </div>
      {showHint && (
        <div className="qws-canvas-host__hint">
          {doc && doc.elements.length > 0
            ? '画布宿主已就绪：元素与容器图层由后续模块接入（当前仅显示网格）'
            : '画布还是空的：图片、文本、箭头、词条卡会出现在这里'}
        </div>
      )}
    </div>
  );
}
