import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  flushPendingDrafts,
  pendingDraftCount,
  registerDraftFlush,
  resetPendingDraftsForTests,
} from './pendingDrafts';

afterEach(() => {
  resetPendingDraftsForTests();
  vi.restoreAllMocks();
});

describe('局部草稿 flush 注册表（R5）', () => {
  it('forceSave 前统一 flush 所有登记的草稿', () => {
    const first = vi.fn();
    const second = vi.fn();
    registerDraftFlush(first);
    registerDraftFlush(second);

    expect(pendingDraftCount()).toBe(2);
    flushPendingDrafts();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('取消登记后不再调用', () => {
    const flush = vi.fn();
    const unregister = registerDraftFlush(flush);
    unregister();
    flushPendingDrafts();
    expect(flush).not.toHaveBeenCalled();
    expect(pendingDraftCount()).toBe(0);
  });

  it('单个草稿抛错不阻断其他草稿', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const after = vi.fn();
    registerDraftFlush(() => {
      throw new Error('坏草稿');
    });
    registerDraftFlush(after);

    expect(() => flushPendingDrafts()).not.toThrow();
    expect(after).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
  });

  it('常驻登记：flush 多次都生效（输入期间持续有草稿）', () => {
    const flush = vi.fn();
    registerDraftFlush(flush);
    flushPendingDrafts();
    flushPendingDrafts();
    expect(flush).toHaveBeenCalledTimes(2);
  });
});
