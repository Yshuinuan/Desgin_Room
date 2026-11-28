import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { MoreHorizontal } from 'lucide-react';

import type { CharacterSummary } from '../../../shared/types';
import {
  coverView,
  formatCategoryCount,
  formatCounts,
  formatDateTime,
  formatRelativeTime,
  nameInitial,
} from './homeModel';

export type RoleCardVariant = 'character' | 'other';

export interface RoleCardProps {
  character: CharacterSummary;
  /** 角色卡：服装/动作口径；奇物卡：品类 + 类别数口径（06 §6.1）。 */
  variant?: RoleCardVariant;
  /** 奇物卡的品类名（来自摘要 kindName）。 */
  kindName?: string;
  /** 是否是当前在 characterStore 里打开的收藏品（首页靠描边区分）。 */
  isCurrent: boolean;
  onOpen(): void;
  onMenu(event: ReactMouseEvent<HTMLElement>): void;
}

/**
 * 角色墙 / 奇物墙卡片（R1、06 §6.1）：封面三级回退 + 名字 + 口径行 + 进度条 + 未归档 + 最近编辑。
 * 两种卡口径故意不同：角色说「服装 N 套 · 动作 M 个」，奇物说品类名 +「类别 N 个」。
 * 两种卡都显示进度与未归档数；封面图 404 时退回首字色块，不显示破图图标。
 */
export function RoleCard({
  character,
  variant = 'character',
  kindName,
  isCurrent,
  onOpen,
  onMenu,
}: RoleCardProps) {
  const cover = coverView(character);
  const imageUrl = cover.kind === 'image' ? cover.url : null;
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  const showImage = imageUrl !== null && !imageFailed;
  const letter = cover.kind === 'letter' ? cover.letter : nameInitial(character.name);
  const isCollectible = variant === 'other';
  const metaLine = isCollectible ? kindName?.trim() || '奇物' : character.source.trim() || '原创';
  const countLine = isCollectible
    ? formatCategoryCount(character.categoryCount)
    : formatCounts(character);

  return (
    <article
      className={`qws-rolecard${isCurrent ? ' is-current' : ''}${
        isCollectible ? ' is-collectible' : ''
      }`}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(event);
      }}
    >
      <button
        type="button"
        className="qws-rolecard__open"
        aria-label={`打开收藏品「${character.name}」`}
        onClick={onOpen}
      >
        <span className="qws-rolecard__cover">
          {showImage ? (
            <img
              src={imageUrl}
              alt=""
              loading="lazy"
              draggable={false}
              onError={() => setImageFailed(true)}
            />
          ) : (
            <span className="qws-rolecard__letter" aria-hidden="true">
              {letter}
            </span>
          )}
          {isCurrent && <span className="qws-rolecard__current">当前打开</span>}
          <span
            className={`qws-rolecard__unarchived${
              character.unarchivedCount === 0 ? ' is-zero' : ''
            }`}
          >
            未归档 {character.unarchivedCount}
          </span>
        </span>
        <span className="qws-rolecard__body">
          <span className="qws-rolecard__name" title={character.name}>
            {character.name}
          </span>
          <span
            className={`qws-rolecard__meta${isCollectible ? ' qws-rolecard__kind' : ''}`}
            title={metaLine}
          >
            {metaLine}
          </span>
          <span className="qws-rolecard__counts">{countLine}</span>
          <span className="qws-rolecard__progress">
            <span className="qws-rolecard__bar" aria-hidden="true">
              <span
                className="qws-rolecard__bar-fill"
                style={{ width: `${Math.max(0, Math.min(100, character.progress))}%` }}
              />
            </span>
            <span className="qws-rolecard__percent">进度 {character.progress}%</span>
          </span>
          <span
            className="qws-rolecard__time"
            title={`最近编辑：${formatDateTime(character.updatedAt) || character.updatedAt}`}
          >
            {formatRelativeTime(character.updatedAt) || '最近编辑未知'}
          </span>
        </span>
      </button>

      <button
        type="button"
        className="qws-rolecard__menu"
        aria-label={`「${character.name}」的更多操作`}
        title="更多操作"
        onClick={(event) => {
          event.stopPropagation();
          onMenu(event);
        }}
      >
        <MoreHorizontal size={14} aria-hidden="true" />
      </button>
    </article>
  );
}
