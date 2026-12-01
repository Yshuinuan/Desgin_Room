/**
 * 缩略图请求并发限流（08 R7）：同时最多 5 张缩略图在加载。
 * 由 IntersectionObserver 可见后才申请槽位；img onLoad/onError/卸载时释放。
 */

export const THUMBNAIL_CONCURRENCY = 5;

interface WaitingTask {
  run(): void;
  cancelled: boolean;
  started: boolean;
}

let active = 0;
const waiting: WaitingTask[] = [];

function pump(): void {
  while (active < THUMBNAIL_CONCURRENCY && waiting.length > 0) {
    const task = waiting.shift() as WaitingTask;
    if (task.cancelled) continue;
    task.started = true;
    active += 1;
    task.run();
  }
}

/**
 * 申请一个缩略图加载槽位；返回幂等的释放函数。
 * 槽位满时挂起，释放后按 FIFO 启动；排队期间取消不会启动。
 */
export function acquireThumbnailSlot(start: () => void): () => void {
  const task: WaitingTask = {
    run: start,
    cancelled: false,
    started: false,
  };

  if (active < THUMBNAIL_CONCURRENCY) {
    task.started = true;
    active += 1;
    start();
  } else {
    waiting.push(task);
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (!task.started) {
      task.cancelled = true;
      return;
    }
    active = Math.max(0, active - 1);
    pump();
  };
}

/** 仅供单测 / 调试观察。 */
export function thumbnailSchedulerState(): { active: number; waiting: number } {
  return { active, waiting: waiting.length };
}

/** 仅供单测：清空挂起队列与计数。 */
export function resetThumbnailSchedulerForTests(): void {
  active = 0;
  waiting.length = 0;
}
