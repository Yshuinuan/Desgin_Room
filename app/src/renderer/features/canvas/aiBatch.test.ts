import { expect, it } from 'vitest';
import type { ImageElement, Term } from '../../../shared/types';
import { buildAnnotations, match } from './aiBatch';
import { buildMoveResult, buildResizeResult } from './geometry';

const sleeve: Term = {
  id: 'term',
  name: '灯笼袖',
  aliases: ['大袖'],
  kind: 'garmentPart',
  summary: '原摘要',
  points: [],
  images: [],
  createdAt: '',
  updatedAt: '',
};
it('改名后重匹配，精确、别名和包含依次匹配；多个包含保留选择权', () => {
  expect(match(' 灯笼袖 ', [sleeve])).toEqual({ terms: [sleeve], suspect: false });
  expect(match('大袖', [sleeve]).terms).toEqual([sleeve]);
  expect(match('宽灯笼袖', [sleeve])).toEqual({ terms: [sleeve], suspect: true });
  const pair = [sleeve, { ...sleeve, id: 'short', name: '短灯笼袖' }];
  expect(match('灯笼', pair)).toEqual({ terms: pair, suspect: true });
  expect(match('袖', pair).terms).toEqual([]);
});
it('使用最新几何生成，移动和缩放后各自的修正落点保持不变', () => {
  const image: ImageElement = {
    type: 'image',
    id: 'img',
    x: 50,
    y: -10,
    width: 300,
    height: 200,
    z: 0,
    fileName: 'x.png',
    originalName: 'x.png',
    byteSize: 10,
    pixelWidth: 300,
    pixelHeight: 200,
  };
  const points = [
    { x: 0.05, y: 0.75 },
    { x: 0.9, y: 0.2 },
    { x: 0.55, y: 0.65 },
  ];
  const items = points.map((tip, i) => ({
    name: '袖',
    tip,
    termId: i === 2 ? undefined : 'term',
    aiOrigin: { model: 'model', at: '2026-11-26T00:00:00Z', confidence: 0.95 },
  }));
  const created = buildAnnotations([image], image, items);
  const moved = buildMoveResult([image, ...created], [image.id], -30, 60);
  const resized = buildResizeResult(moved, image.id, { x: 20, y: 50, width: 600, height: 400 });
  for (const [i, point] of points.entries()) {
    const arrow = resized[2 + i * 2];
    expect(arrow).toMatchObject({
      type: 'arrow',
      aiOrigin: items[i].aiOrigin,
      startElementId: created[i * 2].id,
      endElementId: image.id,
    });
    if (arrow.type !== 'arrow') throw Error();
    expect(arrow.end.x).toBeCloseTo(20 + point.x * 600);
    expect(arrow.end.y).toBeCloseTo(50 + point.y * 400);
  }
});
