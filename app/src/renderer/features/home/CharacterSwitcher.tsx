import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Check, ChevronDown } from 'lucide-react';

import type { CharacterSummary } from '../../../shared/types';
import { characterActions, getQws, toast, unwrap, useCharacterStore } from '../../stores';
import { Button, Input, isImeEnter } from '../../ui';
import './home.css';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 顶栏角色切换器（R7、AC7）：
 * - 显示当前角色名，下拉列出全部角色并按名字过滤；
 * - 切换前强制落盘当前角色（失败则不切），再预读目标角色（读盘错误时留在原角色）；
 * - 在工作台内切换时保留画布 / 划分模式，丢掉属于旧角色的 `?category / ?container / ?focus`。
 */
export function CharacterSwitcher() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentId = useCharacterStore((state) => state.characterId);
  const currentName = useCharacterStore((state) => state.meta?.name ?? null);

  const [open, setOpen] = useState(false);
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [switching, setSwitching] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  const loadCharacters = useCallback(async (): Promise<void> => {
    setStatus('loading');
    try {
      const result = await getQws().characters.list();
      if (!result.ok) throw new Error(result.error.message);
      setCharacters(result.data);
      setError(null);
      setStatus('ready');
    } catch (caught) {
      setError(errorMessage(caught));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setFilter('');
    void loadCharacters();
    const timer = window.setTimeout(() => filterRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, loadCharacters]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const switchTo = async (character: CharacterSummary): Promise<void> => {
    if (switching) return;
    // 已在工作台且选的就是当前角色：没有要切换的，直接收起。
    if (character.id === currentId && location.pathname.endsWith('/workspace')) {
      setOpen(false);
      return;
    }
    setSwitching(true);
    try {
      const saved = await characterActions.forceSave();
      if (!saved) {
        toast('当前收藏品保存失败，已取消切换；请先在状态条重试保存。', 'error', 6000);
        return;
      }
      // 预读目标角色：读盘错误时立刻停下，原角色与当前修改都不受影响（R7）。
      unwrap(await getQws().characters.load(character.id));

      const inWorkspace = location.pathname.endsWith('/workspace');
      const keepPartition =
        new URLSearchParams(location.search).get('mode') === 'partition';
      setOpen(false);
      navigate(
        `/character/${encodeURIComponent(character.id)}/workspace${
          inWorkspace && keepPartition ? '?mode=partition' : ''
        }`,
      );
    } catch (caught) {
      toast(`切换收藏品失败：${errorMessage(caught)}；已留在当前收藏品`, 'error', 6000);
    } finally {
      setSwitching(false);
    }
  };

  const keyword = filter.trim().toLowerCase();
  const visible = characters.filter(
    (character) => keyword === '' || character.name.toLowerCase().includes(keyword),
  );

  // R7 的「显示当前收藏品名」只在工作台内成立；首页 / 词条库显示入口文案。
  const inWorkspace = location.pathname.endsWith('/workspace');
  const label = inWorkspace
    ? currentName ?? (currentId !== null ? '收藏品读取失败' : '选择收藏品')
    : '选择收藏品';

  return (
    <div className="qws-switcher" ref={rootRef}>
      <button
        type="button"
        className="qws-switcher__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={inWorkspace && currentName ? currentName : '切换收藏品'}
        disabled={switching}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="qws-switcher__label">{switching ? '切换中…' : label}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>

      {open && (
        <div className="qws-switcher__panel">
          <div className="qws-switcher__filter">
            <Input
              ref={filterRef}
              value={filter}
              placeholder="按名字过滤…"
              aria-label="按名字过滤收藏品"
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => {
                if (isImeEnter(event)) return;
                if (event.key === 'Enter' && visible.length > 0) {
                  event.preventDefault();
                  void switchTo(visible[0]);
                }
              }}
            />
          </div>

          <div className="qws-switcher__list" role="listbox" aria-label="全部收藏品">
            {status === 'loading' && <div className="qws-switcher__hint">正在加载收藏品…</div>}

            {status === 'error' && (
              <div className="qws-switcher__error">
                <span>读取收藏品列表失败：{error}</span>
                <Button size="sm" variant="ghost" onClick={() => void loadCharacters()}>
                  重试
                </Button>
              </div>
            )}

            {status === 'ready' && visible.length === 0 && (
              <div className="qws-switcher__hint">
                {characters.length === 0 ? '还没有收藏品，去首页新建一个' : '没有匹配的收藏品'}
              </div>
            )}

            {visible.map((character) => (
              <button
                key={character.id}
                type="button"
                role="option"
                aria-selected={character.id === currentId}
                className={`qws-switcher__item${
                  character.id === currentId ? ' is-current' : ''
                }`}
                onClick={() => void switchTo(character)}
              >
                <span className="qws-switcher__item-name">
                  {character.name}
                  {character.id === currentId && <Check size={12} aria-hidden="true" />}
                </span>
                <span className="qws-switcher__item-meta">
                  {character.source.trim() || '原创'} · 进度 {character.progress}%
                  {character.unarchivedCount > 0 ? ` · 未归档 ${character.unarchivedCount}` : ''}
                </span>
              </button>
            ))}
          </div>

          {status === 'ready' && (
            <div className="qws-switcher__foot">切换前自动保存当前收藏品；保存失败会留在原收藏品。</div>
          )}
        </div>
      )}
    </div>
  );
}
