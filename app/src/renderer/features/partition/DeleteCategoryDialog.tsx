/** 删除类别弹层（P2c）：二选一「容器一起删 / 容器保留但不绑类别」，默认后者；strict 最后一个阻止。 */

import { useEffect, useState } from 'react';

import type { Category } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { Button, Modal } from '../../ui';
import { categoryDeleteBlockReason, categoryDeleteImpact } from './partitionLogic';
import { confirmDeleteCategory } from './partitionCommands';
import { partitionUiActions, useCurrentKind, usePartitionUiStore } from './partitionStore';
import './partition.css';

type DeleteMode = 'keep-containers' | 'delete-containers';

export function DeleteCategoryDialog() {
  const deleteCategoryId = usePartitionUiStore((state) => state.deleteCategoryId);
  const doc = useCharacterDoc();
  const { kind } = useCurrentKind();
  const [mode, setMode] = useState<DeleteMode>('keep-containers');

  useEffect(() => {
    setMode('keep-containers');
  }, [deleteCategoryId]);

  const category: Category | undefined = deleteCategoryId
    ? doc?.categories.find((item) => item.id === deleteCategoryId)
    : undefined;

  useEffect(() => {
    if (deleteCategoryId && !category) partitionUiActions.closeDeleteCategory();
  }, [deleteCategoryId, category]);

  if (!deleteCategoryId || !doc || !category) return null;

  const impact = categoryDeleteImpact(doc, category.id);
  const blockReason = categoryDeleteBlockReason(doc, kind, category.id);
  const close = (): void => partitionUiActions.closeDeleteCategory();

  return (
    <Modal
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={`删除类别「${category.name}」`}
      width={520}
      footer={
        blockReason ? (
          <Button variant="primary" onClick={close}>
            知道了
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                confirmDeleteCategory(category.id, mode);
              }}
            >
              删除类别
            </Button>
          </>
        )
      }
    >
      <div className="qws-partition-form">
        <p className="qws-partition-hint">
          该类别下有 <strong>{impact.containers}</strong> 个容器、<strong>{impact.links}</strong>{' '}
          条元素关联、涉及 <strong>{impact.elements}</strong> 个元素。元素在任何情况下都不会被删除。
        </p>

        {blockReason ? (
          <p className="qws-partition-error" role="alert">
            {blockReason}
          </p>
        ) : (
          <>
            <div className="qws-partition-choice" role="radiogroup" aria-label="容器处理方式">
              <label className={`qws-partition-choice__option${mode === 'keep-containers' ? ' is-active' : ''}`}>
                <input
                  type="radio"
                  name="delete-category-mode"
                  checked={mode === 'keep-containers'}
                  onChange={() => setMode('keep-containers')}
                />
                <span className="qws-partition-choice__body">
                  <span className="qws-partition-choice__title">容器保留，但不绑类别（默认）</span>
                  <span className="qws-partition-choice__desc">
                    {impact.containers > 0
                      ? `${impact.containers} 个容器会进入「未分类」，关联关系保留。`
                      : '当前没有容器。'}
                  </span>
                </span>
              </label>

              <label className={`qws-partition-choice__option${mode === 'delete-containers' ? ' is-active' : ''}`}>
                <input
                  type="radio"
                  name="delete-category-mode"
                  checked={mode === 'delete-containers'}
                  onChange={() => setMode('delete-containers')}
                />
                <span className="qws-partition-choice__body">
                  <span className="qws-partition-choice__title">容器一起删</span>
                  <span className="qws-partition-choice__desc">
                    {impact.containers > 0
                      ? `${impact.containers} 个容器与 ${impact.links} 条关联会一起消失，元素留在画布上。`
                      : '当前没有容器。'}
                  </span>
                </span>
              </label>
            </div>

            <p className="qws-partition-hint">两种方式都可以用 Ctrl+Z 撤销。</p>
          </>
        )}
      </div>
    </Modal>
  );
}
