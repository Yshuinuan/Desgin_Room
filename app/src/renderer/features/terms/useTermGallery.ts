/** P3d 图库数据加载（08 R2）：只用 P0d 的 `requireTermGalleryApi`。 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { requireTermGalleryApi } from '../../../shared/ipc';
import type { ImageLibraryResult } from '../../../shared/ipc';
import { getQws } from '../../stores';
import { useWindowFocus } from './useTermHooks';

export type TermGalleryStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface TermGalleryState {
  status: TermGalleryStatus;
  data: ImageLibraryResult | null;
  error: string | null;
}

export interface UseTermGalleryResult extends TermGalleryState {
  /** 重新拉 library；会保留旧数据直到新结果返回。成功时返回新数据。 */
  refresh(): Promise<ImageLibraryResult | null>;
}

const INITIAL: TermGalleryState = { status: 'idle', data: null, error: null };

export function useTermGallery(active: boolean): UseTermGalleryResult {
  const [state, setState] = useState<TermGalleryState>(INITIAL);
  const tokenRef = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;

  const refresh = useCallback(async (): Promise<ImageLibraryResult | null> => {
    const token = (tokenRef.current += 1);
    setState((previous) => ({
      ...previous,
      status: 'loading',
      error: null,
    }));
    try {
      const result = await requireTermGalleryApi(getQws()).imageLibrary();
      if (token !== tokenRef.current) return null;
      if (!result.ok) {
        setState((previous) => ({
          ...previous,
          status: 'error',
          error: result.error.message,
        }));
        return null;
      }
      setState({ status: 'ready', data: result.data, error: null });
      return result.data;
    } catch (error) {
      if (token !== tokenRef.current) return null;
      setState((previous) => ({
        ...previous,
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      }));
      return null;
    }
  }, []);

  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);

  useWindowFocus(() => {
    if (activeRef.current) void refresh();
  });

  return { ...state, refresh };
}
