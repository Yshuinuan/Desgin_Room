/**
 * P1b 数据兼容：旧画布 JSON 里的箭头没有 strokeWidth / colorIndex 时，
 * 主进程 validateCanvasDoc 必须补默认值；非法值 clamp / 回退，不整份拒绝。
 */

import { describe, expect, it } from 'vitest';

import { validateCanvasDoc } from '../../../main/storage/validate';
import type { ArrowElement } from '../../../shared/types';

function arrowDoc(overrides: Record<string, unknown> = {}): unknown {
  return {
    characterId: 'char-1',
    categories: [],
    containers: [],
    elements: [
      {
        id: 'arrow-1',
        type: 'arrow',
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        z: 1,
        start: { x: 0, y: 0 },
        end: { x: 10, y: 10 },
        label: '',
        startElementId: null,
        endElementId: null,
        ...overrides,
      },
    ],
  };
}

function parseArrow(overrides: Record<string, unknown> = {}): ArrowElement {
  const doc = validateCanvasDoc(arrowDoc(overrides), 'char-1');
  const element = doc.elements[0];
  if (!element || element.type !== 'arrow') throw new Error('应当得到箭头元素');
  return element;
}

describe('箭头新字段兼容（P1b R5）', () => {
  it('旧箭头缺少字段时补默认值 2.5 / 4', () => {
    const arrow = parseArrow();
    expect(arrow.strokeWidth).toBe(2.5);
    expect(arrow.colorIndex).toBe(4);
  });

  it('越界值 clamp 到 1–6 / 0–7', () => {
    expect(parseArrow({ strokeWidth: 0, colorIndex: -3 })).toMatchObject({
      strokeWidth: 1,
      colorIndex: 0,
    });
    expect(parseArrow({ strokeWidth: 99, colorIndex: 99 })).toMatchObject({
      strokeWidth: 6,
      colorIndex: 7,
    });
  });

  it('颜色小数四舍五入；非数字回退默认值', () => {
    expect(parseArrow({ colorIndex: 3.6 })).toMatchObject({ colorIndex: 4 });
    expect(parseArrow({ strokeWidth: '3', colorIndex: '2' })).toMatchObject({
      strokeWidth: 2.5,
      colorIndex: 4,
    });
    expect(parseArrow({ strokeWidth: null, colorIndex: null })).toMatchObject({
      strokeWidth: 2.5,
      colorIndex: 4,
    });
  });

  it('合法值保留', () => {
    expect(parseArrow({ strokeWidth: 4, colorIndex: 1 })).toMatchObject({
      strokeWidth: 4,
      colorIndex: 1,
    });
  });

  it('自绑定 / 悬空绑定校验没有被放宽', () => {
    expect(() =>
      validateCanvasDoc(
        {
          characterId: 'char-1',
          categories: [],
          containers: [],
          elements: [
            {
              id: 'arrow-1',
              type: 'arrow',
              x: 0,
              y: 0,
              width: 10,
              height: 10,
              z: 1,
              start: { x: 0, y: 0 },
              end: { x: 10, y: 10 },
              label: '',
              startElementId: 'arrow-1',
              endElementId: null,
            },
          ],
        },
        'char-1',
      ),
    ).toThrow(/箭头不能绑定自身/);
    expect(() =>
      validateCanvasDoc(
        {
          characterId: 'char-1',
          categories: [],
          containers: [],
          elements: [
            {
              id: 'arrow-1',
              type: 'arrow',
              x: 0,
              y: 0,
              width: 10,
              height: 10,
              z: 1,
              start: { x: 0, y: 0 },
              end: { x: 10, y: 10 },
              label: '',
              startElementId: 'missing',
              endElementId: null,
            },
          ],
        },
        'char-1',
      ),
    ).toThrow(/绑定的元素不存在/);
  });
});
