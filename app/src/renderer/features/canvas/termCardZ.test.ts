/** P1c R2：AI 落地的词条卡放底层，AI 文本与箭头仍在上层。 */

import { describe, expect, it } from 'vitest';

import type { CanvasElement, ImageElement } from '../../../shared/types';
import { buildAnnotations } from './aiBatch';

function byType<T extends CanvasElement['type']>(
  elements: CanvasElement[],
  type: T,
  index: number,
): Extract<CanvasElement, { type: T }> {
  const matched = elements.filter((element) => element.type === type)[index];
  if (!matched) throw new Error(`缺少 ${type} #${index}`);
  return matched as Extract<CanvasElement, { type: T }>;
}

describe('AI 落地词条卡 z 序（P1c）', () => {
  const image: ImageElement = {
    type: 'image',
    id: 'img',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    z: 5,
    fileName: 'x.png',
    originalName: 'x.png',
    byteSize: 10,
    pixelWidth: 400,
    pixelHeight: 300,
  };

  it('termCard 低于所有现有元素；AI 文本与箭头保持上层', () => {
    const items = [
      { name: '袴', termId: 'term-1', tip: { x: 0.5, y: 0.5 }, aiOrigin: origin() },
      { name: '襷', termId: 'term-2', tip: { x: 0.4, y: 0.4 }, aiOrigin: origin() },
      { name: '普通文本', tip: { x: 0.3, y: 0.3 }, aiOrigin: origin() },
    ];
    const created = buildAnnotations([image], image, items);
    expect(created).toHaveLength(6);

    const card1 = byType(created, 'termCard', 0);
    const arrow1 = byType(created, 'arrow', 0);
    const card2 = byType(created, 'termCard', 1);
    const arrow2 = byType(created, 'arrow', 1);
    const textCard = byType(created, 'text', 0);
    const arrow3 = byType(created, 'arrow', 2);

    expect(card1.z).toBe(4);
    expect(card2.z).toBe(3);
    expect(card1.z).toBeLessThan(image.z);
    expect(card2.z).toBeLessThan(image.z);
    expect(textCard.z).toBeGreaterThan(image.z);
    for (const arrow of [arrow1, arrow2, arrow3]) {
      expect(arrow.z).toBeGreaterThan(image.z);
    }
    expect(arrow1.z).toBeGreaterThan(card1.z);
    expect(arrow1.startElementId).toBe(card1.id);
    expect(arrow1.endElementId).toBe(image.id);
  });

  it('空画布上的 AI 词条卡从 0 往下，箭头从 1 往上', () => {
    const created = buildAnnotations([], image, [
      { name: '袴', termId: 'term', tip: { x: 0.5, y: 0.5 }, aiOrigin: origin() },
    ]);
    expect(byType(created, 'termCard', 0).z).toBe(0);
    expect(byType(created, 'arrow', 0).z).toBe(1);
  });
});

function origin() {
  return { model: 'model', at: '2026-11-26T00:00:00Z', confidence: 0.9 };
}
