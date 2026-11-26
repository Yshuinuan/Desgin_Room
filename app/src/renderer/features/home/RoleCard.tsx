import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { MoreHorizontal } from 'lucide-react';

import type { CharacterSummary } from '../../../shared/types';
import {
  coverView,
  formatCounts,
  formatDateTime,
  formatRelativeTime,
  nameInitial,
} from './homeModel';

export interface RoleCardProps {
  character: CharacterSummary;
  /** 是否是当前在 characterStore 里打开的角色（首页靠描边区分）。 */
  isCurrent: boolean;
  onOpen(): void;
  onMenu(event: ReactMouseEvent<HTMLElement>): void;
}

/**
 * 角色墙卡片（R1）：封面三级回退 + 名字/出处 + 服装动作计数 + 进度条 + 未归档 + 最近编辑。
 * 封面图 404（qws:// 找不到文件）时退回首字色块，不显示破图图标（R9）。
 */
export function RoleCard({ character, isCurrent, onOpen, onMenu }: RoleCardProps) {
  const cover = coverView(character);
  const imageUrl = cover.kind === 'image' ? cover.url : null;
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  const showImage = imageUrl !== null && !imageFailed;
  const letter = cover.kind === 'letter' ? cover.letter : nameInitial(character.name);

  return (
    <article
      className={`qws-rolecard${isCurrent ? ' is-current' : ''}`}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(event);
      }}
    >
      <button
        type="button"
        className="qws-rolecard__open"
        aria-label={`打开角色「${character.name}」`}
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
          {character.unarchivedCount > 0 && (
            <span className="qws-rolecard__unarchived">未归档 {character.unarchivedCount}</span>
          )}
        </span>
        <span className="qws-rolecard__body">
          <span className="qws-rolecard__name" title={character.name}>
            {character.name}
          </span>
          <span className="qws-rolecard__source" title={character.source || '原创'}>
            {character.source.trim() || '原创'}
          </span>
          <span className="qws-rolecard__counts">{formatCounts(character)}</span>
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
