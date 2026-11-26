/**
 * 词条库页面的引用扫描（R6、R12、R13）：
 * - 只读加载全部角色文档，用 P0 `domain` 同口径统计每个词条被多少张词条卡引用；
 * - 只在进入页面、窗口重新聚焦、词条增删后调用，不在每次渲染做；
 * - 任何角色文档读取失败 → status=error，卡片计数退回 `terms.list()` 的 referenceCount。
 *
 * 说明：主进程的 `characters.list()` 会跳过损坏的角色目录，因此本地扫描发现不了这类坏目录；
 * 单词条详情以 `terms.references(id)` 为准（损坏目录存在时它抛 VALIDATION_ERROR）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { CharacterDocRef } from '../../../shared/domain';
import { getQws } from '../../stores';
import { countTermCards } from './termLogic';
import { useWindowFocus } from './useTermHooks';

export type TermReferenceScanStatus = 'loading' | 'ready' | 'error';

export interface TermReferenceScanState {
  status: TermReferenceScanStatus;
  /** 本地扫描得到的词条卡计数；失败时为 null（调用方退回 P0 的 referenceCount）。 */
  counts: Map<string, number> | null;
  error: string | null;
  /** 成功读到文档的角色数。 */
  scannedCharacters: number;
}

const INITIAL: TermReferenceScanState = {
  status: 'loading',
  counts: null,
  error: null,
  scannedCharacters: 0,
};

export interface TermReferenceScanApi extends TermReferenceScanState {
  refresh(): Promise<void>;
}

export function useTermReferenceScan(): TermReferenceScanApi {
  const [state, setState] = useState<TermReferenceScanState>(INITIAL);
  const tokenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      tokenRef.current += 1;
    };
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const token = (tokenRef.current += 1);
    setState((previous) => ({
      ...previous,
      status: 'loading',
      error: null,
    }));

    try {
      const listed = await getQws().characters.list();
      if (!listed.ok) throw new Error(listed.error.message);

      const bundles = await Promise.allSettled(
        listed.data.map((summary) => getQws().characters.load(summary.id)),
      );
      const docs: CharacterDocRef[] = [];
      const failures: string[] = [];
      bundles.forEach((result, index) => {
        const summary = listed.data[index];
        if (result.status === 'rejected') {
          failures.push(`${summary.name}：${String(result.reason)}`);
          return;
        }
        if (!result.value.ok) {
          failures.push(`${summary.name}：${result.value.error.message}`);
          return;
        }
        docs.push({
          characterId: result.value.data.meta.id,
          characterName: result.value.data.meta.name,
          doc: result.value.data.doc,
        });
      });

      if (!mountedRef.current || token !== tokenRef.current) return;

      if (failures.length > 0) {
        setState({
          status: 'error',
          counts: null,
          error: `引用统计暂不可用：${failures.length} 个角色文档读取失败（${failures[0]}）`,
          scannedCharacters: docs.length,
        });
        return;
      }

      setState({
        status: 'ready',
        counts: countTermCards(docs),
        error: null,
        scannedCharacters: docs.length,
      });
    } catch (error) {
      if (!mountedRef.current || token !== tokenRef.current) return;
      setState({
        status: 'error',
        counts: null,
        error: `引用统计暂不可用：${error instanceof Error ? error.message : String(error)}`,
        scannedCharacters: 0,
      });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useWindowFocus(() => {
    void refresh();
  });

  return { ...state, refresh };
}
