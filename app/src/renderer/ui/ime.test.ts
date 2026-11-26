import { afterEach, describe, expect, it } from 'vitest';

import {
  isImeComposing,
  isImeEnter,
  resetImeCompositionForTests,
  trackImeCompositionEnd,
  trackImeCompositionStart,
} from './ime';

afterEach(() => {
  resetImeCompositionForTests();
});

describe('IME 组合态判定（R3）', () => {
  it('nativeEvent.isComposing / keyCode 229 / isComposing 都判为组合态', () => {
    expect(isImeComposing({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeComposing({ keyCode: 229 })).toBe(true);
    expect(isImeComposing({ nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeComposing({ isComposing: true })).toBe(true);
    expect(isImeComposing({ key: 'Enter' })).toBe(false);
  });

  it('组合态 Enter 不执行业务动作；普通 Enter 放行', () => {
    expect(isImeEnter({ key: 'Enter', keyCode: 229 })).toBe(true);
    expect(isImeEnter({ key: 'Enter', nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeEnter({ key: 'Enter', nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeEnter({ key: 'a', isComposing: true })).toBe(false);
    expect(isImeEnter({ key: 'Enter' })).toBe(false);
    expect(isImeEnter(null)).toBe(false);
  });

  it('compositionstart / compositionend 标记可作为兜底', () => {
    expect(isImeEnter({ key: 'Enter' })).toBe(false);
    trackImeCompositionStart();
    expect(isImeComposing()).toBe(true);
    expect(isImeEnter({ key: 'Enter' })).toBe(true);
    trackImeCompositionEnd();
    expect(isImeComposing()).toBe(false);
    expect(isImeEnter({ key: 'Enter' })).toBe(false);
  });
});
