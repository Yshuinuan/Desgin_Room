import { createId } from '../../../shared/ids';
import type { CanvasElement, ImageElement, Point, ElementBase, Term } from '../../../shared/types';
import { normalizeTermName } from '../../../shared/domain';
import { nextZ, withArrowGeometry, bottomZ } from './geometry';
export interface Annotation {
  name: string;
  termId?: string;
  tip: Point;
  aiOrigin: NonNullable<ElementBase['aiOrigin']>;
}
export function match(name: string, terms: readonly Term[]) {
  const n = normalizeTermName(name);
  const exact = terms.filter((t) => normalizeTermName(t.name) === n);
  if (exact.length) return { terms: exact, suspect: false };
  const aliases = terms.filter((t) => t.aliases.some((a) => normalizeTermName(a) === n));
  if (aliases.length) return { terms: aliases, suspect: false };
  return {
    terms: terms.filter((t) => {
      const v = normalizeTermName(t.name);
      return n.length >= 2 && v.length >= 2 && (n.includes(v) || v.includes(n));
    }),
    suspect: true,
  };
}
export function buildAnnotations(
  elements: CanvasElement[],
  image: ImageElement,
  items: Annotation[],
) {
  const added: CanvasElement[] = [];
  const rows = Math.max(1, Math.floor(image.height / 96));
  let topZ = nextZ(elements);
  let cardBottomZ = bottomZ(elements);
  for (const [i, item] of items.entries()) {
    const isTermCard = Boolean(item.termId);
    const base = {
      id: createId(12),
      x: image.x + image.width + 60 + 260 * Math.floor(i / rows),
      y: image.y + 96 * (i % rows),
      width: 220,
      height: 72,
      // P1c R2：AI 生成的词条卡放底层；AI 文本与箭头保持在上层。
      z: isTermCard ? cardBottomZ-- : topZ++,
      aiOrigin: item.aiOrigin,
    };
    const card: CanvasElement = item.termId
      ? { ...base, type: 'termCard', termId: item.termId }
      : {
          ...base,
          height: 42,
          type: 'text',
          text: item.name,
          size: 'annotation',
          bold: false,
          color: 'default',
        };
    added.push(
      card,
      withArrowGeometry({
        ...base,
        id: createId(12),
        type: 'arrow',
        z: topZ++,
        label: item.name,
        startElementId: card.id,
        endElementId: image.id,
        start: { x: card.x, y: card.y + card.height / 2 },
        end: { x: image.x + image.width * item.tip.x, y: image.y + image.height * item.tip.y },
      }),
    );
  }
  return added;
}
