/** 撤销栈的纯数组操作（容量上限由 UNDO_LIMIT 控制）。 */

/** 把当前快照压入撤销栈，超出容量丢弃最旧的。 */
export function pushSnapshot<T>(past: readonly T[], snapshot: T, limit: number): T[] {
  const next = [...past, snapshot];
  if (next.length <= limit) return next;
  return next.slice(next.length - limit);
}
