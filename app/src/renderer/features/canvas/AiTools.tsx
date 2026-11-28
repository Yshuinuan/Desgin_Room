import { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { AppSettings, ImageElement, Point, TermKind } from '../../../shared/types';
import type { Label, Recognition } from '../../../shared/ai';
import { TERM_KIND_LABELS } from '../../../shared/constants';
import { findKind, termKindLabel } from '../../../shared/kinds';
import { Button } from '../../ui/Button';
import { normalizeTermName } from '../../../shared/domain';
import { Modal } from '../../ui/Modal';
import {
  characterActions,
  useCharacterDoc,
  useCharacterMeta,
  useCharacterStore,
} from '../../stores/characterStore';
import { useSelectionStore } from '../../stores/selectionStore';
import { flushPendingDrafts } from '../../stores/pendingDrafts';
import { termActions, useTermStore } from '../../stores/termStore';
import { toast } from '../../stores/uiStore';
import { useTermKindCatalog } from '../terms/useTermKindCatalog';
import { buildAnnotations, match, type Annotation } from './aiBatch';
import './ai.css';

/**
 * 画布右栏的 AI 入口（P1c R4）：
 * - 只保留「识别标签」与 Review 面板；设置已迁到 P4b 的 /settings。
 * - 只有恰好选中一张图片时出现；未启用时给禁用按钮 + 设置链接。
 */
export function AiTools() {
  const [settings, setSettings] = useState<AppSettings>();
  const doc = useCharacterDoc();
  const selection = useSelectionStore();
  const target =
    selection.elementIds.length === 1 && !selection.containerIds.length
      ? doc?.elements.find((e) => e.id === selection.elementIds[0])
      : undefined;
  useEffect(() => {
    void window.qws.settings.get().then((r) => {
      if (r.ok) setSettings(r.data);
      else toast(r.error.message, 'error');
    });
  }, []);
  if (!settings || !doc || target?.type !== 'image') return null;
  if (!settings.ai.enabled) {
    return (
      <div className="qws-canvas-inspector__section">
        <div className="qws-canvas-inspector__section-title">AI 标签</div>
        <Button size="sm" disabled title="AI 识图未启用">
          识别标签
        </Button>
        <p className="qws-canvas-inspector__hint">
          AI 识图未启用，
          <Link to="/settings">去设置</Link>
        </p>
      </div>
    );
  }
  return (
    <div className="qws-canvas-inspector__section">
      <div className="qws-canvas-inspector__section-title">AI 标签</div>
      <Review
        key={doc.characterId + ':' + target.id}
        image={target}
        id={doc.characterId}
        service={settings.ai.baseUrl}
      />
    </div>
  );
}

interface Draft extends Label {
  checked: boolean;
  tip: Point;
  choice?: string;
}
function Review({ image, id, service }: { image: ImageElement; id: string; service: string }) {
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [active, focus] = useState(0);
  const [result, setResult] = useState<Recognition>(),
    [rows, setRows] = useState<Draft[]>([]);
  const terms = useTermStore((s) => s.terms);
  const { kinds } = useTermKindCatalog();
  const meta = useCharacterMeta();
  const currentTermKinds = findKind(kinds, meta?.kindId ?? 'character')?.termKinds ?? [];
  const typeOptions = useMemo(() => {
    const base =
      currentTermKinds.length > 0
        ? currentTermKinds
        : Object.entries(TERM_KIND_LABELS).map(([id, label]) => ({ id, label }));
    const seen = new Set(base.map((option) => option.id));
    const extras = rows
      .filter((row) => !seen.has(row.type))
      .map((row) => ({ id: row.type, label: TERM_KIND_LABELS[row.type] ?? row.type }));
    return [...base, ...extras];
  }, [currentTermKinds, rows]);
  const ticket = useRef(0),
    lock = useRef(false);
  const created = useRef(new Map<string, string>());
  function cancel() {
    ticket.current++;
    void window.qws.ai.cancel(id, image.id);
  }
  useEffect(
    () => () => {
      ticket.current++;
      void window.qws.ai.cancel(id, image.id);
    },
    [id, image.id],
  );
  const close = () => {
    cancel();
    show(false);
    wait(false);
    lock.current = false;
  };
  function target() {
    const state = useCharacterStore.getState();
    const item = state.doc?.elements.find((e) => e.id === image.id);
    if (state.characterId !== id || item?.type !== 'image' || item.fileName !== image.fileName)
      throw Error('目标图片已改变');
    return item;
  }
  async function request(refresh: boolean) {
    if (lock.current) return;
    lock.current = true;
    const t = ++ticket.current;
    show(true);
    wait(true);
    fail('');
    if (!refresh) {
      setResult(undefined);
      setRows([]);
      created.current.clear();
    }
    focus(0);
    try {
      flushPendingDrafts();
      if (characterActions.hasUnsavedChanges() && !(await characterActions.forceSave()))
        throw Error('画布保存失败');
      if (t !== ticket.current) return;
      target();
      const [r, library] = await Promise.all([
        window.qws.ai.recognize(id, image.id, refresh),
        termActions.load(),
      ]);
      if (t !== ticket.current) return;
      if (!r.ok) throw Error(r.error.message);
      if (!library.ok) throw Error(library.error.message);
      setResult(r.data);
      setRows(
        r.data.labels.map((l) => ({
          ...l,
          checked: false,
          tip: { x: l.bbox[0] + l.bbox[2] / 2, y: l.bbox[1] + l.bbox[3] / 2 },
        })),
      );
    } catch (e) {
      if (t === ticket.current) fail(String(e));
    } finally {
      if (t === ticket.current) {
        wait(false);
        lock.current = false;
      }
    }
  }
  function change(i: number, patch: Partial<Draft>) {
    setRows((old) => old.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  function choice(row: Draft) {
    const m = match(row.name, terms);
    return row.choice ?? (m.terms.length === 1 ? m.terms[0].id : 'text');
  }
  async function confirm() {
    if (lock.current || !result) return;
    lock.current = true;
    wait(true);
    fail('');
    const t = ticket.current;
    try {
      const items: Annotation[] = [];
      for (const row of rows.filter((r) => r.checked)) {
        if (t !== ticket.current) return;
        target();
        const name = row.name.trim();
        if (!name || name.length > 40) throw Error('名称须为 1–40 字');
        let termId = choice(row);
        if (termId === 'new') {
          const normalized = normalizeTermName(name);
          const previous =
            created.current.get(normalized) ?? termActions.getByNormalizedName(name)?.id;
          if (previous) termId = previous;
          else {
            const r = await termActions.create({ name, kind: row.type, summary: '', points: [] });
            if (!r.ok) throw Error(r.error.message);
            termId = r.data.term.id;
            created.current.set(normalized, termId);
          }
        }
        items.push({
          name,
          termId: termId === 'text' ? undefined : termId,
          tip: row.tip,
          aiOrigin: { model: result.model, at: result.at, confidence: row.confidence },
        });
      }
      if (t !== ticket.current || !items.length) return;
      const latest = target();
      characterActions.commit((doc) => {
        doc.elements.push(...buildAnnotations(doc.elements, latest, items));
      });
      close();
    } catch (e) {
      if (t === ticket.current) fail(String(e));
    } finally {
      if (t === ticket.current) {
        wait(false);
        lock.current = false;
      }
    }
  }
  const [zoom, setZoom] = useState(1);
  const row = rows[active];
  return (
    <>
      <Button size="sm" onClick={() => request(false)}>
        识别标签
      </Button>
      <p className="qws-canvas-inspector__hint">
        识别时会将图片发送至 {service}。命中缓存时可离线使用。
      </p>
      <Modal
        open={open}
        onOpenChange={close}
        title="识图候选"
        width={860}
        footer={
          <>
            <Button onClick={close}>取消</Button>
            <Button disabled={busy} onClick={() => request(Boolean(result))}>
              {result ? '强制重新识别' : '获取候选'}
            </Button>
            <Button
              variant="primary"
              disabled={busy || !rows.some((r) => r.checked)}
              onClick={confirm}
            >
              生成标注
            </Button>
          </>
        }
      >
        <p>识别服务：{service}。获取候选时优先读取缓存；需要识别时会向该服务发送图片。</p>
        {busy && <p role="status">正在处理…</p>}
        {error && <p role="alert">{error}</p>}
        {result && (
          <>
            <p>
              {result.cached ? '上次的结果（缓存）' : '本次识别'} · {rows.length} 条候选
              {result.dropped > 0 && ' · 已丢弃 ' + result.dropped + ' 条无效或重复项'}
              {result.limited > 0 && ' · 已按置信度限制数量'}
            </p>
            <div className="ai-review">
              <div>
                <label className="ai-zoom">
                  预览缩放{' '}
                  <input
                    type="range"
                    min="1"
                    max="3"
                    step="0.25"
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                  />{' '}
                  {Math.round(zoom * 100)}%
                </label>
                <div className="ai-preview-scroll">
                  <div style={{ width: zoom * 100 + '%' }}>
                    <div
                      className="ai-preview"
                      onClick={(e) => {
                        const b = e.currentTarget.querySelector('img')!.getBoundingClientRect();
                        if (
                          !b.width ||
                          !b.height ||
                          e.clientX < b.left ||
                          e.clientX > b.right ||
                          e.clientY < b.top ||
                          e.clientY > b.bottom
                        )
                          return;
                        change(active, {
                          tip: {
                            x: (e.clientX - b.left) / b.width,
                            y: (e.clientY - b.top) / b.height,
                          },
                        });
                      }}
                    >
                      <img
                        style={{ maxHeight: zoom * 50 + 'vh' }}
                        src={result.previewUrl}
                        alt={image.originalName}
                      />
                      {row && (
                        <>
                          <span
                            className="ai-box"
                            style={{
                              left: row.bbox[0] * 100 + '%',
                              top: row.bbox[1] * 100 + '%',
                              width: row.bbox[2] * 100 + '%',
                              height: row.bbox[3] * 100 + '%',
                            }}
                          />
                          <svg
                            className="ai-tip"
                            style={{ left: row.tip.x * 100 + '%', top: row.tip.y * 100 + '%' }}
                            viewBox="0 0 24 24"
                          >
                            <path
                              d="M0 24L5 10L8 16L21 3L24 6L11 19L16 22Z"
                              fill="#ed543b"
                              stroke="white"
                            />
                          </svg>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <p>当前候选：{row?.name}。点击图片可调整箭头尖端。</p>
              </div>
              <fieldset aria-label="候选标签" disabled={busy}>
                <Button
                  size="sm"
                  onClick={() => setRows(rows.map((r) => ({ ...r, checked: true })))}
                >
                  全选
                </Button>{' '}
                <Button
                  size="sm"
                  onClick={() => setRows(rows.map((r) => ({ ...r, checked: false })))}
                >
                  全不选
                </Button>
                {rows.map((r, i) => {
                  const m = match(r.name, terms);
                  const selected = r.choice ?? (m.terms.length === 1 ? m.terms[0].id : 'text');
                  const reference = terms.find((term) => term.id === selected);
                  return (
                    <section
                      aria-label={r.name}
                      key={i}
                      className={i === active ? 'active' : ''}
                      onFocus={() => focus(i)}
                      onClick={() => focus(i)}
                    >
                      <span>
                        <input
                          type="checkbox"
                          aria-label={`保留候选 ${i + 1}：${r.name}`}
                          checked={r.checked}
                          onChange={(e) => change(i, { checked: e.target.checked })}
                        />
                        <span>保留</span>
                      </span>
                      <input
                        aria-label="标签名称"
                        maxLength={40}
                        value={r.name}
                        onChange={(e) => change(i, { name: e.target.value, choice: undefined })}
                      />
                      <select
                        aria-label="类型"
                        value={r.type}
                        onChange={(e) => change(i, { type: e.target.value as TermKind })}
                      >
                        {typeOptions.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <p>
                        {r.note} · 置信度 {Math.round(r.confidence * 100)}%
                      </p>
                      {m.terms.length > 0 && (
                        <p>
                          {m.terms.length > 1 ? '多个匹配' : m.suspect ? '疑似匹配' : '匹配词条'}：
                          {m.terms.map((v) => v.name).join('、')}
                        </p>
                      )}
                      <select
                        aria-label="生成方式"
                        value={selected}
                        onChange={(e) => change(i, { choice: e.target.value })}
                      >
                        <option value="text">普通文本</option>
                        <option value="new">新建空词条</option>
                        {terms.map((v) => (
                          <option key={v.id} value={v.id}>
                            引用：{v.name}
                          </option>
                        ))}
                      </select>
                      {reference && (
                        <details>
                          <summary>查看词条</summary>
                          <strong>{reference.name}</strong> · {termKindLabel(reference.kind, kinds)}
                          <p>{reference.summary || '暂无摘要'}</p>
                          {reference.points.length > 0 && (
                            <ul>
                              {reference.points.map((point, index) => (
                                <li key={index}>{point}</li>
                              ))}
                            </ul>
                          )}
                        </details>
                      )}
                    </section>
                  );
                })}
              </fieldset>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
