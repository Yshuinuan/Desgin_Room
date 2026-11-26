import { unarchivedElements } from '../../../shared/domain';
import { characterActions, useCharacterDoc, useSaveStatus } from '../../stores/characterStore';
import { toast } from '../../stores/uiStore';

const SAVE_LABELS: Record<string, string> = {
  idle: '—',
  dirty: '未保存',
  saving: '保存中…',
  saved: '已保存',
  error: '保存失败',
};

/** 底部状态条（R12）：未归档 n、元素数、保存状态；失败可重试。 */
export function StatusBar() {
  const doc = useCharacterDoc();
  const { saveState, saveError } = useSaveStatus();
  const unarchivedCount = doc ? unarchivedElements(doc).length : 0;
  const elementCount = doc?.elements.length ?? 0;

  const retry = async (): Promise<void> => {
    const ok = await characterActions.retrySave();
    if (!ok) toast('重试保存仍然失败，请检查数据目录是否可写', 'error');
  };

  return (
    <footer className="qws-statusbar">
      <span
        className={`qws-statusbar__item${
          unarchivedCount > 0 ? ' qws-statusbar__item--warning' : ''
        }`}
      >
        未归档 {unarchivedCount}
      </span>
      <span className="qws-statusbar__item">元素 {elementCount}</span>
      <div className="qws-statusbar__spacer" />
      <span
        className={`qws-statusbar__save qws-statusbar__save--${saveState}`}
        data-qws-save-state={saveState}
        title={saveError ?? undefined}
      >
        {SAVE_LABELS[saveState] ?? saveState}
      </span>
      {saveState === 'error' && (
        <button type="button" className="qws-statusbar__retry" onClick={() => void retry()}>
          重试
        </button>
      )}
    </footer>
  );
}
