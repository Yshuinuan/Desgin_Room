/**
 * 局部文本草稿的 flush 注册表（P6 收口，R5）。
 *
 * P2 的文本输入为了撤销粒度，会在组件本地保留最多 800ms 的草稿；窗口关闭、切模式、
 * 切角色、离开工作台、搜索跳转都只 flush `characterStore`，最后一段文字可能还没进 store。
 * 这些组件在挂载时登记一个「同步提交草稿」的回调，`characterActions.forceSave()` 在落盘
 * 前先调用 `flushPendingDrafts()`，保证所有强制落盘路径都能带上本地草稿。
 *
 * 约束：
 * - 回调必须是同步的（内部调用 `characterActions.commit`，然后由 forceSave 落盘）；
 * - 回调抛错不能阻断其他草稿与最终落盘；
 * - 该模块不依赖 React / store，避免循环依赖。
 */

export type DraftFlush = () => void;

const flushes = new Set<DraftFlush>();

/** 登记一个草稿 flush；返回取消登记函数。 */
export function registerDraftFlush(flush: DraftFlush): () => void {
  flushes.add(flush);
  return () => {
    flushes.delete(flush);
  };
}

/** 依次同步 flush 所有已登记的草稿；单个失败只记录，不阻断后续与落盘。 */
export function flushPendingDrafts(): void {
  for (const flush of [...flushes]) {
    try {
      flush();
    } catch (error) {
      console.error('[qws] 草稿提交失败：', error);
    }
  }
}

/** 当前登记的草稿数量（单测 / 自检用）。 */
export function pendingDraftCount(): number {
  return flushes.size;
}

/** 仅供单测：清空登记表。 */
export function resetPendingDraftsForTests(): void {
  flushes.clear();
}
