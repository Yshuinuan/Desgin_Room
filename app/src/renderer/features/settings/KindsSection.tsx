import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';

import type { KindConfig } from '../../../shared/types';
import { confirm, getQws, toast, unwrap } from '../../stores';
import { invalidateSearchCache } from '../search/searchCache';
import { Button, Field, Input, Modal, Textarea, isImeEnter } from '../../ui';
import {
  addPresetDraft,
  addTermKindDraft,
  canDeleteKind,
  countCollectionsByKind,
  draftHasChanges,
  draftToUpdate,
  duplicateKindNameHint,
  formatKindMeta,
  kindDeleteMessage,
  kindToDraft,
  moveItem,
  removePresetDraft,
  removeTermKindDraft,
  validateKindDraft,
  validateNewKindName,
  type KindDraft,
  type PresetDraft,
} from './kindsModel';

type SectionStatus = 'loading' | 'ready' | 'error';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function kindApi() {
  const api = getQws().kinds;
  if (!api) throw new Error('当前预加载未提供品类配置接口，请更新到 v3');
  return api;
}

/**
 * 设置页「品类」区（06 §5.5、§9；P4c R4）：
 * - 列出内置 + 自定义品类，显示结构、预设数量、词条类型数量、收藏品数量；
 * - 编辑显示名、预设类别名/清单（已有预设 id 不可删）、词条类型、AI 提示词；
 * - promptVersion 由主进程在提示词变化时自动 +1，不在这里手填；
 * - 新建自定义品类；删除仅限「自定义且没有收藏品」。
 */
export function KindsSection() {
  const [status, setStatus] = useState<SectionStatus>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kinds, setKinds] = useState<KindConfig[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [countsError, setCountsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<KindDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newError, setNewError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const titleId = useId();
  const nameId = useId();
  const promptId = useId();
  const newNameId = useId();

  const selectedKind = useMemo(
    () => kinds.find((kind) => kind.id === selectedId) ?? null,
    [kinds, selectedId],
  );
  const count = selectedKind ? (counts[selectedKind.id] ?? 0) : 0;
  const deleteAllowed = selectedKind ? canDeleteKind(selectedKind, count) : false;
  const dirty = Boolean(draft && selectedKind && draftHasChanges(draft, selectedKind));

  const load = useCallback(async (): Promise<void> => {
    setStatus('loading');
    setLoadError(null);
    try {
      const api = kindApi();
      const [kindsResult, collectionsResult] = await Promise.all([
        api.list(),
        getQws().characters.list(),
      ]);
      if (!kindsResult.ok) throw new Error(kindsResult.error.message);
      setKinds(kindsResult.data);
      if (collectionsResult.ok) {
        setCounts(countCollectionsByKind(collectionsResult.data));
        setCountsError(null);
      } else {
        setCounts({});
        setCountsError(collectionsResult.error.message);
      }
      setSelectedId((previous) =>
        previous && kindsResult.data.some((kind) => kind.id === previous)
          ? previous
          : (kindsResult.data[0]?.id ?? null),
      );
      setSavedNote(null);
      setStatus('ready');
    } catch (caught) {
      setLoadError(errorMessage(caught));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setDraft(selectedKind ? kindToDraft(selectedKind) : null);
    setSaveError(null);
  }, [selectedKind]);

  const updateDraft = (patch: Partial<KindDraft>): void => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
    setSaveError(null);
    setSavedNote(null);
  };

  const patchPreset = (index: number, patch: Partial<PresetDraft>): void => {
    setDraft((current) =>
      current
        ? {
            ...current,
            categoryPresets: current.categoryPresets.map((preset, i) =>
              i === index ? { ...preset, ...patch } : preset,
            ),
          }
        : current,
    );
    setSaveError(null);
    setSavedNote(null);
  };

  const patchChecklist = (presetIndex: number, itemIndex: number, value: string): void => {
    setDraft((current) =>
      current
        ? {
            ...current,
            categoryPresets: current.categoryPresets.map((preset, i) =>
              i === presetIndex
                ? {
                    ...preset,
                    checklist: preset.checklist.map((item, j) => (j === itemIndex ? value : item)),
                  }
                : preset,
            ),
          }
        : current,
    );
    setSaveError(null);
    setSavedNote(null);
  };

  const movePresetChecklist = (presetIndex: number, itemIndex: number, delta: number): void => {
    setDraft((current) =>
      current
        ? {
            ...current,
            categoryPresets: current.categoryPresets.map((preset, i) =>
              i === presetIndex
                ? { ...preset, checklist: moveItem(preset.checklist, itemIndex, delta) }
                : preset,
            ),
          }
        : current,
    );
    setSaveError(null);
    setSavedNote(null);
  };

  const removeChecklistItem = (presetIndex: number, itemIndex: number): void => {
    setDraft((current) =>
      current
        ? {
            ...current,
            categoryPresets: current.categoryPresets.map((preset, i) =>
              i === presetIndex
                ? { ...preset, checklist: preset.checklist.filter((_, j) => j !== itemIndex) }
                : preset,
            ),
          }
        : current,
    );
    setSaveError(null);
    setSavedNote(null);
  };

  const patchTermKind = (index: number, patch: Partial<KindDraft['termKinds'][number]>): void => {
    setDraft((current) =>
      current
        ? {
            ...current,
            termKinds: current.termKinds.map((option, i) =>
              i === index ? { ...option, ...patch } : option,
            ),
          }
        : current,
    );
    setSaveError(null);
    setSavedNote(null);
  };

  const selectKind = async (kindId: string): Promise<void> => {
    if (kindId === selectedId) return;
    if (dirty) {
      const discard = await confirm({
        title: '放弃未保存的品类修改？',
        message: '切换品类会丢失当前编辑内容。',
        confirmLabel: '放弃修改',
        danger: true,
      });
      if (!discard) return;
    }
    setSelectedId(kindId);
    setSaveError(null);
    setSavedNote(null);
  };

  const refresh = async (): Promise<void> => {
    if (dirty) {
      const discard = await confirm({
        title: '放弃未保存的品类修改？',
        message: '刷新会重新读取品类配置并丢失当前编辑内容。',
        confirmLabel: '放弃修改',
        danger: true,
      });
      if (!discard) return;
    }
    await load();
  };

  const save = async (): Promise<void> => {
    if (!draft || !selectedKind || saving) return;
    const duplicate = duplicateKindNameHint(kinds, draft.name, draft.id);
    const errors = validateKindDraft(draft, selectedKind);
    if (duplicate) errors.unshift(duplicate);
    if (errors.length > 0) {
      setSaveError(errors.join('；'));
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const updated = unwrap(await kindApi().update(draftToUpdate(draft)));
      setKinds((current) => current.map((kind) => (kind.id === updated.id ? updated : kind)));
      invalidateSearchCache();
      setSavedNote(
        `已保存 · 提示词版本 v${updated.promptVersion}${
          updated.aiPrompt ? '' : '（当前使用通用兜底提示词）'
        }`,
      );
      toast(`品类「${updated.name}」已保存`, 'success');
    } catch (caught) {
      setSaveError(`保存失败：${errorMessage(caught)}`);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (): Promise<void> => {
    if (!selectedKind || !deleteAllowed || deleting) return;
    const accepted = await confirm({
      title: `删除品类「${selectedKind.name}」`,
      message: kindDeleteMessage(selectedKind, count),
      confirmLabel: '删除品类',
      danger: true,
    });
    if (!accepted) return;
    setDeleting(true);
    setSaveError(null);
    try {
      unwrap(await kindApi().remove(selectedKind.id));
      const remaining = kinds.filter((kind) => kind.id !== selectedKind.id);
      setKinds(remaining);
      setSelectedId(remaining[0]?.id ?? null);
      invalidateSearchCache();
      toast(`已删除品类「${selectedKind.name}」`, 'success');
    } catch (caught) {
      setSaveError(`删除失败：${errorMessage(caught)}`);
    } finally {
      setDeleting(false);
    }
  };

  const openNew = (): void => {
    setNewName('');
    setNewError(null);
    setNewOpen(true);
  };

  const createKind = async (): Promise<void> => {
    if (creating) return;
    const nameError = validateNewKindName(newName);
    if (nameError) {
      setNewError(nameError);
      return;
    }
    const duplicate = duplicateKindNameHint(kinds, newName);
    if (duplicate) {
      setNewError(duplicate);
      return;
    }
    setCreating(true);
    setNewError(null);
    try {
      const created = unwrap(await kindApi().create({ name: newName.trim() }));
      setKinds((current) => [...current, created]);
      setCounts((current) => ({ ...current, [created.id]: 0 }));
      setSelectedId(created.id);
      setNewOpen(false);
      setNewName('');
      setSavedNote(null);
      invalidateSearchCache();
      toast(`品类「${created.name}」已创建`, 'success');
    } catch (caught) {
      setNewError(`创建失败：${errorMessage(caught)}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <section className="qws-settings__section" aria-labelledby={titleId}>
      <div className="qws-settings__section-head">
        <h2 id={titleId} className="qws-settings__section-title">
          品类
        </h2>
        <div className="qws-kinds__head-actions">
          <Button size="sm" variant="ghost" onClick={() => void refresh()} disabled={status === 'loading'}>
            <RefreshCw size={13} aria-hidden="true" />
            刷新
          </Button>
          <Button size="sm" variant="secondary" onClick={openNew}>
            <Plus size={13} aria-hidden="true" />
            新建品类
          </Button>
        </div>
      </div>
      <p className="qws-settings__section-hint">
        品类决定新建收藏品时预置的类别、清单、词条类型与 AI 提示词；已建收藏品的类别/清单不会因改配置而变化。
        内置品类不可删除；自定义品类有收藏品时也不能删除。
      </p>

      {status === 'loading' && <div className="qws-kinds__state">正在读取品类…</div>}

      {status === 'error' && (
        <div className="qws-settings__error" role="alert">
          <span>品类读取失败：{loadError ?? '未知错误'}</span>
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            重试
          </Button>
        </div>
      )}

      {status === 'ready' && (
        <>
          {countsError && (
            <div className="qws-kinds__warning" role="status">
              收藏品数量读取失败（{countsError}）；删除时主进程仍会校验，可能拒绝操作。
            </div>
          )}

          {kinds.length === 0 ? (
            <div className="qws-kinds__state">还没有品类，先新建一个。</div>
          ) : (
            <div className="qws-kinds">
              <div className="qws-kinds__list" role="tablist" aria-label="品类列表">
                {kinds.map((kind) => (
                  <button
                    key={kind.id}
                    type="button"
                    role="tab"
                    aria-selected={kind.id === selectedId}
                    className={`qws-kinds__item${kind.id === selectedId ? ' is-active' : ''}`}
                    onClick={() => void selectKind(kind.id)}
                  >
                    <span className="qws-kinds__item-name">
                      {kind.name}
                      <span className={`qws-kinds__badge${kind.builtIn ? ' is-builtin' : ''}`}>
                        {kind.builtIn ? '内置' : '自定义'}
                      </span>
                    </span>
                    <span className="qws-kinds__item-meta">
                      {formatKindMeta(kind, counts[kind.id] ?? 0)}
                    </span>
                  </button>
                ))}
              </div>

              {draft && selectedKind && (
                <div className="qws-kinds__editor">
                  <div className="qws-kinds__editor-head">
                    <div>
                      <div className="qws-kinds__editor-title">{selectedKind.name}</div>
                      <div className="qws-kinds__editor-meta">
                        kindId：{selectedKind.id} · 结构：{selectedKind.structure}（建后锁定）
                      </div>
                    </div>
                    <span className={`qws-kinds__badge${selectedKind.builtIn ? ' is-builtin' : ''}`}>
                      {selectedKind.builtIn ? '内置品类' : '自定义品类'}
                    </span>
                  </div>

                  <Field label="显示名" htmlFor={nameId} hint="只改显示名；数据里只存 kindId，已有收藏品不受影响">
                    <Input
                      id={nameId}
                      value={draft.name}
                      disabled={saving}
                      onChange={(event) => updateDraft({ name: event.target.value })}
                    />
                  </Field>

                  <section className="qws-kinds__group" aria-label="预设类别">
                    <div className="qws-kinds__group-head">
                      <span className="qws-kinds__group-title">预设类别</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() =>
                          updateDraft({
                            categoryPresets: [...draft.categoryPresets, addPresetDraft()],
                          })
                        }
                      >
                        <Plus size={12} aria-hidden="true" />
                        添加预设类别
                      </Button>
                    </div>
                    <p className="qws-kinds__hint">
                      已有预设的 id 不能删除（只可改名 / 改清单）；新追加的预设可以删除。只影响以后新建的类别。
                    </p>

                    {draft.categoryPresets.map((preset, presetIndex) => (
                      <fieldset className="qws-kinds__preset" key={preset.id}>
                        <legend>
                          {preset.isNew ? '新预设' : '预设'} · {preset.id}
                        </legend>
                        <div className="qws-kinds__preset-head">
                          <Field label="类别名称" hint="新建类别时用这个名字">
                            <Input
                              aria-label={`预设类别 ${presetIndex + 1} 名称`}
                              value={preset.name}
                              disabled={saving}
                              onChange={(event) => patchPreset(presetIndex, { name: event.target.value })}
                            />
                          </Field>
                          <span className="qws-kinds__preset-count">
                            清单 {preset.checklist.length} 项
                          </span>
                          {preset.isNew && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={saving}
                              onClick={() =>
                                setDraft((current) =>
                                  current ? removePresetDraft(current, presetIndex) : current,
                                )
                              }
                            >
                              删除预设
                            </Button>
                          )}
                        </div>

                        <div className="qws-kinds__checklist">
                          {preset.checklist.map((item, itemIndex) => (
                            <div className="qws-kinds__check-row" key={`${preset.id}-${itemIndex}`}>
                              <Input
                                aria-label={`清单条目 ${itemIndex + 1}`}
                                value={item}
                                disabled={saving}
                                onChange={(event) =>
                                  patchChecklist(presetIndex, itemIndex, event.target.value)
                                }
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="上移清单条目"
                                disabled={saving || itemIndex === 0}
                                onClick={() => movePresetChecklist(presetIndex, itemIndex, -1)}
                              >
                                ↑
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="下移清单条目"
                                disabled={saving || itemIndex === preset.checklist.length - 1}
                                onClick={() => movePresetChecklist(presetIndex, itemIndex, 1)}
                              >
                                ↓
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="删除清单条目"
                                disabled={saving}
                                onClick={() => removeChecklistItem(presetIndex, itemIndex)}
                              >
                                ×
                              </Button>
                            </div>
                          ))}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={saving}
                            onClick={() =>
                              patchPreset(presetIndex, { checklist: [...preset.checklist, ''] })
                            }
                          >
                            <Plus size={12} aria-hidden="true" />
                            添加清单条目
                          </Button>
                        </div>
                      </fieldset>
                    ))}
                  </section>

                  <section className="qws-kinds__group" aria-label="词条类型">
                    <div className="qws-kinds__group-head">
                      <span className="qws-kinds__group-title">词条类型</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() =>
                          setDraft((current) =>
                            current
                              ? { ...current, termKinds: [...current.termKinds, addTermKindDraft(current)] }
                              : current,
                          )
                        }
                      >
                        <Plus size={12} aria-hidden="true" />
                        添加词条类型
                      </Button>
                    </div>
                    <p className="qws-kinds__hint">
                      只影响以后新建的词条与显示；旧词条保留原类型 id。id 全局唯一（旧六值只能用于角色品类）。
                    </p>
                    <div className="qws-kinds__term-list">
                      {draft.termKinds.map((option, index) => (
                        <div className="qws-kinds__term-row" key={`${option.id}-${index}`}>
                          <Input
                            aria-label={`词条类型 ${index + 1} id`}
                            value={option.id}
                            disabled={saving}
                            onChange={(event) => patchTermKind(index, { id: event.target.value })}
                          />
                          <Input
                            aria-label={`词条类型 ${index + 1} 显示名`}
                            value={option.label}
                            disabled={saving}
                            onChange={(event) => patchTermKind(index, { label: event.target.value })}
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="删除词条类型"
                            disabled={saving}
                            onClick={() =>
                              setDraft((current) =>
                                current ? removeTermKindDraft(current, index) : current,
                              )
                            }
                          >
                            ×
                          </Button>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="qws-kinds__group" aria-label="AI 提示词">
                    <div className="qws-kinds__group-head">
                      <span className="qws-kinds__group-title">AI 提示词</span>
                      <span className="qws-kinds__version">当前版本 v{draft.promptVersion}</span>
                    </div>
                    <Field
                      label="识别提示词"
                      htmlFor={promptId}
                      hint="修改后保存时主进程会自动把 promptVersion +1；留空使用通用兜底提示词。只影响本品类 AI 缓存。"
                    >
                      <Textarea
                        id={promptId}
                        value={draft.aiPrompt}
                        rows={6}
                        disabled={saving}
                        onChange={(event) => updateDraft({ aiPrompt: event.target.value })}
                      />
                    </Field>
                    <div className="qws-kinds__prompt-actions">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving || draft.aiPrompt === ''}
                        onClick={() => updateDraft({ aiPrompt: '' })}
                      >
                        清空提示词（使用通用兜底）
                      </Button>
                    </div>
                  </section>

                  {saveError && (
                    <div className="qws-settings__error" role="alert">
                      {saveError}
                    </div>
                  )}

                  <div className="qws-kinds__actions">
                    <Button variant="primary" onClick={() => void save()} disabled={saving || deleting}>
                      {saving ? '保存中…' : '保存品类'}
                    </Button>
                    {savedNote && (
                      <span className="qws-settings__saved" role="status">
                        {savedNote}
                      </span>
                    )}
                    <span className="qws-kinds__spacer" />
                    <Button
                      variant="danger"
                      onClick={() => void remove()}
                      disabled={!deleteAllowed || saving || deleting}
                      title={kindDeleteMessage(selectedKind, count)}
                    >
                      {deleting ? '删除中…' : '删除品类'}
                    </Button>
                  </div>
                  {!deleteAllowed && (
                    <p className="qws-kinds__hint">{kindDeleteMessage(selectedKind, count)}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      <Modal
        open={newOpen}
        onOpenChange={(next) => {
          if (!creating) setNewOpen(next);
        }}
        title="新建自定义品类"
        width={480}
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button variant="primary" onClick={() => void createKind()} disabled={creating}>
              {creating ? '创建中…' : '创建品类'}
            </Button>
          </>
        }
      >
        <div className="qws-settings__form">
          <Field
            label="品类名称（必填）"
            htmlFor={newNameId}
            hint="默认结构 loose、一个「<名>拆解」预设类别（空清单）、5 个通用词条类型、提示词留空（通用兜底）；建好后可在本页继续修改。"
          >
            <Input
              id={newNameId}
              value={newName}
              placeholder="例如：生物"
              invalid={Boolean(newError)}
              onChange={(event) => {
                setNewName(event.target.value);
                setNewError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  if (isImeEnter(event)) return;
                  event.preventDefault();
                  void createKind();
                }
              }}
            />
          </Field>
          {newError && (
            <div className="qws-settings__error" role="alert">
              {newError}
            </div>
          )}
        </div>
      </Modal>
    </section>
  );
}
