import { beforeEach, describe, expect, it } from 'vitest';

import {
  THUMBNAIL_CONCURRENCY,
  acquireThumbnailSlot,
  resetThumbnailSchedulerForTests,
  thumbnailSchedulerState,
} from './thumbnailScheduler';

describe('缩略图并发限流（AC12）', () => {
  beforeEach(() => {
    resetThumbnailSchedulerForTests();
  });

  it('最多同时 5 个；释放一个后按 FIFO 启动排队项', () => {
    const started: number[] = [];
    const releases: Array<() => void> = [];
    for (let index = 0; index < THUMBNAIL_CONCURRENCY; index += 1) {
      releases.push(acquireThumbnailSlot(() => started.push(index)));
    }
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(thumbnailSchedulerState()).toEqual({ active: 5, waiting: 0 });

    releases.push(acquireThumbnailSlot(() => started.push(5)));
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(thumbnailSchedulerState()).toEqual({ active: 5, waiting: 1 });

    releases[0]();
    releases[0](); // 幂等
    expect(started).toEqual([0, 1, 2, 3, 4, 5]);
    expect(thumbnailSchedulerState()).toEqual({ active: 5, waiting: 0 });

    for (const release of releases) release();
    expect(thumbnailSchedulerState()).toEqual({ active: 0, waiting: 0 });
  });

  it('排队期间取消不会启动，也不占槽位', () => {
    const started: string[] = [];
    const releases: Array<() => void> = [];
    for (let index = 0; index < THUMBNAIL_CONCURRENCY; index += 1) {
      releases.push(acquireThumbnailSlot(() => started.push(`a${index}`)));
    }
    const cancelled = acquireThumbnailSlot(() => started.push('cancelled'));
    const next = acquireThumbnailSlot(() => started.push('next'));
    cancelled();
    expect(thumbnailSchedulerState()).toEqual({ active: 5, waiting: 2 });

    releases[0]();
    expect(started).toContain('next');
    expect(started).not.toContain('cancelled');
    expect(thumbnailSchedulerState()).toEqual({ active: 5, waiting: 0 });

    next();
    for (const release of releases) release();
    expect(thumbnailSchedulerState()).toEqual({ active: 0, waiting: 0 });
  });
});
