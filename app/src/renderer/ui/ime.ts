/**
 * 中文输入法（IME）组合态判定（P6 返修，R3）。
 *
 * 背景：输入法还在组合拼音时按 Enter 是「选词 / 上屏」，不是业务提交。若 Enter 分支不判断
 * 组合态，会创建拼音角色、跳转或关闭弹层，甚至打断输入法。
 *
 * 判定顺序：
 * 1. Chromium 在组合期发出的 keydown 通常带 `nativeEvent.isComposing = true`；
 * 2. 部分输入法 / 平台只给 `keyCode === 229`；
 * 3. 最后用全局 compositionstart / compositionend 标记兜底（某些合成事件会丢字段）。
 *
 * 用法：所有「Enter 触发提交 / 新建 / 跳转 / 关闭」的文本输入先调用 `isImeEnter(event)`；
 * 纯文本域里的 Enter 若需要换行，也应在组合期直接放行给输入法处理。
 */

export interface ImeEventLike {
  key?: string;
  keyCode?: number;
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
}

let composing = false;
let trackingInstalled = false;

/** 组合开始标记；由 compositionstart 监听器调用，单测可直接调用。 */
export function trackImeCompositionStart(): void {
  composing = true;
}

/** 组合结束标记；由 compositionend / window blur 调用。 */
export function trackImeCompositionEnd(): void {
  composing = false;
}

/** 仅供单测。 */
export function resetImeCompositionForTests(): void {
  composing = false;
}

/** 在渲染层入口安装一次全局组合态监听（幂等）。 */
export function installImeCompositionTracking(): void {
  if (trackingInstalled || typeof document === 'undefined') return;
  trackingInstalled = true;
  document.addEventListener('compositionstart', trackImeCompositionStart, true);
  document.addEventListener('compositionend', trackImeCompositionEnd, true);
  if (typeof window !== 'undefined') {
    // 输入法未正常结束（切窗口 / 失焦）时清掉标记，避免 Enter 永久被吞。
    window.addEventListener('blur', trackImeCompositionEnd);
  }
}

/** 当前是否处于 IME 组合态。 */
export function isImeComposing(event?: ImeEventLike | null): boolean {
  if (composing) return true;
  if (!event) return false;
  const native = event.nativeEvent;
  return (
    event.isComposing === true ||
    native?.isComposing === true ||
    event.keyCode === 229 ||
    native?.keyCode === 229
  );
}

/** Enter 是否应让给输入法（组合态选词 / 上屏），不执行业务动作。 */
export function isImeEnter(event?: ImeEventLike | null): boolean {
  if (!event) return false;
  return (event.key === 'Enter' || event.keyCode === 13) && isImeComposing(event);
}
