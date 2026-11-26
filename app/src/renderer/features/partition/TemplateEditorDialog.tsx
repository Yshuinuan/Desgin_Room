/**
 * 全局拆解模板编辑弹层（P2，R9）：
 * 服装 / 动作两个页签，可增删改名、调顺序；保存写回 `模板/服装.json`、`模板/动作.json`。
 * 改模板不影响已建类别（新建时才复制）。
 */

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';

import { CATEGORY_KIND_LABELS } from '../../../shared/constants';
import type { CategoryKind, TemplateItem } from '../../../shared/types';
import { toast } from '../../stores/uiStore';
import { Button, IconButton, Input, Modal, isImeEnter } from '../../ui';
import { findTemplate, prepareTemplateForSave, CATEGORY_KIND_ORDER } from './partitionLogic';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';
import './partition.css';

type TemplateDrafts = Record<CategoryKind, TemplateItem[]>;

function itemsFromTemplate(items: readonly TemplateItem[]): TemplateItem[] {
  return items.map((item, index) => ({ name: item.name, order: index + 1 }));
}

function moveItem(items: TemplateItem[], index: number, delta: number): TemplateItem[] {
  const target = index + delta;
  if (target < 0 || target >= items.length) return items;
  const next = items.slice();
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next.map((entry, itemIndex) => ({ ...entry, order: itemIndex + 1 }));
}

export function TemplateEditorDialog() {
  const open = usePartitionUiStore((state) => state.templateDialogOpen);
  const templates = usePartitionUiStore((state) => state.templates);
  const templatesStatus = usePartitionUiStore((state) => state.templatesStatus);
  const templatesError = usePartitionUiStore((state) => state.templatesError);
  const [tab, setTab] = useState<CategoryKind>('outfit');
  const [drafts, setDrafts] = useState<TemplateDrafts>({
    outfit: [],
    action: [],
  });
  const [newNames, setNewNames] = useState<Record<CategoryKind, string>>({ outfit: '', action: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab('outfit');
    setNewNames({ outfit: '', action: '' });
    setError(null);
    setSaving(false);
    const current = usePartitionUiStore.getState().templates;
    setDrafts({
      outfit: itemsFromTemplate(findTemplate(current, 'outfit').items),
      action: itemsFromTemplate(findTemplate(current, 'action').items),
    });
    void partitionUiActions.loadTemplates();
  }, [open]);

  useEffect(() => {
    if (!open || !templates) return;
    setDrafts({
      outfit: itemsFromTemplate(findTemplate(templates, 'outfit').items),
      action: itemsFromTemplate(findTemplate(templates, 'action').items),
    });
  }, [open, templates]);

  const updateDraft = (kind: CategoryKind, items: TemplateItem[]): void => {
    setDrafts((current) => ({ ...current, [kind]: items }));
    setError(null);
  };

  const addItem = (kind: CategoryKind): void => {
    const name = newNames[kind].trim();
    if (!name) {
      setError('清单项名称不能为空');
      return;
    }
    updateDraft(kind, [...drafts[kind], { name, order: drafts[kind].length + 1 }]);
    setNewNames((current) => ({ ...current, [kind]: '' }));
  };

  const save = async (): Promise<void> => {
    if (saving) return;
    const outfit = prepareTemplateForSave('outfit', drafts.outfit);
    if (!outfit.ok) {
      setError(`服装模板：${outfit.error}`);
      setTab('outfit');
      return;
    }
    const action = prepareTemplateForSave('action', drafts.action);
    if (!action.ok) {
      setError(`动作模板：${action.error}`);
      setTab('action');
      return;
    }
    setSaving(true);
    const result = await partitionUiActions.saveTemplates([outfit.template, action.template]);
    setSaving(false);
    if (!result.ok) {
      setError(result.error ?? '模板保存失败');
      return;
    }
    toast('模板已保存；已建类别的清单不受影响', 'success');
    partitionUiActions.closeTemplateEditor();
  };

  const items = drafts[tab];

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!saving && !next) partitionUiActions.closeTemplateEditor();
      }}
      title="编辑全局模板"
      width={620}
      footer={
        <>
          <Button variant="ghost" onClick={() => partitionUiActions.closeTemplateEditor()} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving}>
            {saving ? '保存中…' : '保存模板'}
          </Button>
        </>
      }
    >
      <div className="qws-partition-template">
        <div className="qws-partition-tabs" role="tablist" aria-label="模板类型">
          {CATEGORY_KIND_ORDER.map((kind) => (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={tab === kind}
              className={`qws-partition-tab${tab === kind ? ' is-active' : ''}`}
              onClick={() => {
                setTab(kind);
                setError(null);
              }}
            >
              {CATEGORY_KIND_LABELS[kind]}
              <span className="qws-partition-tab__count">{drafts[kind].length}</span>
            </button>
          ))}
        </div>

        {templatesStatus === 'error' && templatesError && (
          <p className="qws-partition-error">模板读取失败：{templatesError}（保存仍会尝试写入）</p>
        )}

        <div className="qws-partition-template__list">
          {items.map((item, index) => (
            <div className="qws-partition-template__row" key={`${tab}-${index}`}>
              <span className="qws-partition-template__order">{index + 1}</span>
              <Input
                value={item.name}
                aria-label={`${CATEGORY_KIND_LABELS[tab]}模板第 ${index + 1} 项`}
                onChange={(event) => {
                  const name = event.target.value;
                  updateDraft(
                    tab,
                    items.map((entry, itemIndex) =>
                      itemIndex === index ? { ...entry, name } : entry,
                    ),
                  );
                }}
              />
              <IconButton
                label="上移"
                size="sm"
                disabled={index === 0}
                onClick={() => updateDraft(tab, moveItem(items, index, -1))}
              >
                <ArrowUp size={14} />
              </IconButton>
              <IconButton
                label="下移"
                size="sm"
                disabled={index === items.length - 1}
                onClick={() => updateDraft(tab, moveItem(items, index, 1))}
              >
                <ArrowDown size={14} />
              </IconButton>
              <IconButton
                label="删除这一项"
                size="sm"
                disabled={items.length <= 1}
                onClick={() => updateDraft(tab, items.filter((_, itemIndex) => itemIndex !== index))}
              >
                <Trash2 size={14} />
              </IconButton>
            </div>
          ))}
          {items.length === 0 && <p className="qws-partition-hint">至少保留 1 项。</p>}
        </div>

        <div className="qws-partition-template__add">
          <Input
            value={newNames[tab]}
            placeholder="新增清单项名称"
            aria-label="新增模板清单项"
            onChange={(event) => setNewNames((current) => ({ ...current, [tab]: event.target.value }))}
            onKeyDown={(event) => {
              if (isImeEnter(event)) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                addItem(tab);
              }
            }}
          />
          <Button onClick={() => addItem(tab)}>添加</Button>
        </div>

        {error && (
          <p className="qws-partition-error" role="alert">
            {error}
          </p>
        )}

        <p className="qws-partition-hint">
          保存只改全局模板；已经建好的类别清单不变（它们是在新建时复制的）。
        </p>
      </div>
    </Modal>
  );
}
