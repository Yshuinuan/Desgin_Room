/** 类别检查器里的拆解清单（P2，R8）：勾选、备注、增删改名、拖拽排序、进度。 */

import { useMemo, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import { GripVertical, Plus, Trash2 } from 'lucide-react';

import type { Category } from '../../../shared/types';
import { checklistProgress } from '../../../shared/domain';
import { Button, Checkbox, IconButton, Input, isImeEnter } from '../../ui';
import {
  addChecklistItem,
  deleteChecklistItem,
  moveChecklistItem,
  toggleChecklistItem,
  updateChecklistItem,
} from './partitionCommands';
import { CommitInput, ProgressBar, Section } from './partitionUi';
import './partition.css';

interface DropState {
  itemId: string;
  position: 'before' | 'after';
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function ChecklistEditor({ category }: { category: Category }) {
  const [newName, setNewName] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropState, setDropState] = useState<DropState | null>(null);
  const dragRef = useRef<string | null>(null);
  const items = useMemo(
    () => category.checklist.slice().sort((a, b) => a.order - b.order),
    [category.checklist],
  );
  const progress = checklistProgress(category.checklist);
  const complete = progress.total > 0 && progress.checked === progress.total;

  const add = (): void => {
    const name = newName.trim();
    if (!name) return;
    if (addChecklistItem(category.id, name)) setNewName('');
  };

  const clearDrag = (): void => {
    dragRef.current = null;
    setDragging(null);
    setDropState(null);
  };

  const handleDrop = (): void => {
    const draggedId = dragRef.current;
    const target = dropState;
    if (!draggedId || !target || draggedId === target.itemId) {
      clearDrag();
      return;
    }
    moveChecklistItem(category.id, draggedId, target.itemId, target.position);
    clearDrag();
  };

  return (
    <Section
      title="拆解清单"
      extra={
        <span className={`qws-partition-checklist__count${complete ? ' is-complete' : ''}`}>
          {progress.checked}/{progress.total}
        </span>
      }
    >
      <div className="qws-partition-checklist__summary">
        <ProgressBar percent={progress.percent} />
        <span className="qws-partition-checklist__percent">{progress.percent}%</span>
        <span
          className={`qws-partition-checklist__state${complete ? ' is-complete' : ''}`}
          title="全部勾完 = 拆完；差一项也算拆解中"
        >
          {progress.total === 0 ? '还没有清单项' : complete ? '已拆完' : '拆解中'}
        </span>
      </div>

      <div
        className="qws-partition-checklist"
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setDropState(null);
        }}
      >
        {items.map((item) => {
          const isDropBefore =
            dropState?.itemId === item.id && dropState.position === 'before';
          const isDropAfter = dropState?.itemId === item.id && dropState.position === 'after';
          return (
            <div
              key={item.id}
              className={[
                'qws-partition-checklist__row',
                item.checked ? 'is-checked' : '',
                dragging === item.id ? 'is-dragging' : '',
                isDropBefore ? 'is-drop-before' : '',
                isDropAfter ? 'is-drop-after' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              draggable
              onDragStart={(event) => {
                if (isTypingTarget(event.target)) {
                  event.preventDefault();
                  return;
                }
                dragRef.current = item.id;
                setDragging(item.id);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', item.id);
              }}
              onDragEnd={clearDrag}
              onDragOver={(event: ReactDragEvent<HTMLElement>) => {
                if (!dragRef.current || dragRef.current === item.id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const rect = event.currentTarget.getBoundingClientRect();
                setDropState({
                  itemId: item.id,
                  position: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after',
                });
              }}
              onDrop={(event) => {
                event.preventDefault();
                handleDrop();
              }}
            >
              <span className="qws-partition-checklist__grip" title="拖动排序" aria-hidden="true">
                <GripVertical size={12} />
              </span>
              <div className="qws-partition-checklist__main">
                <div className="qws-partition-checklist__line">
                  <Checkbox
                    checked={item.checked}
                    onChange={(checked) => toggleChecklistItem(category.id, item.id, checked)}
                  />
                  <CommitInput
                    className="qws-partition-checklist__name"
                    value={item.name}
                    normalize={(raw) => raw.trim()}
                    validate={(next) => (next ? null : '清单项名称不能为空')}
                    onCommit={(name) => updateChecklistItem(category.id, item.id, { name })}
                    ariaLabel={`清单项：${item.name}`}
                  />
                  <IconButton
                    label="删除这一项"
                    size="sm"
                    onClick={() => deleteChecklistItem(category.id, item.id)}
                  >
                    <Trash2 size={13} />
                  </IconButton>
                </div>
                <CommitInput
                  className="qws-partition-checklist__note"
                  value={item.note}
                  placeholder="一行备注（可选）"
                  ariaLabel={`${item.name} 的备注`}
                  onCommit={(note) => updateChecklistItem(category.id, item.id, { note })}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="qws-partition-checklist__add">
        <Input
          value={newName}
          placeholder="新增清单项"
          aria-label="新增清单项"
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => {
            if (isImeEnter(event)) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button size="sm" onClick={add} disabled={!newName.trim()}>
          <Plus size={13} aria-hidden="true" />
          添加
        </Button>
      </div>
    </Section>
  );
}
