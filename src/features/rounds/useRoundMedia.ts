import type { MediaAsset } from './types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrepareRoundMediaMutation } from './api';
import { errorMessage } from '@/components/Feedback';

interface MediaPreparation {
  roundId?: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  loaded: number;
  total: number;
  error: string;
  assets: Record<string, MediaAsset>;
}
interface MediaResources {
  controller: AbortController | null;
  assets: Map<string, MediaAsset>;
  ready: boolean;
  pending: Promise<boolean> | null;
}
const empty: MediaPreparation = { status: 'idle', loaded: 0, total: 0, error: '', assets: {} };

async function decodeImage(url: string, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const image = new Image();
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      image.src = '';
      reject(new Error('Media loading aborted'));
    };
    image.onload = () => {
      void image.decode().then(
        () => {
          cleanup();
          resolve();
        },
        () => {
          cleanup();
          if (image.complete && image.naturalWidth > 0) resolve();
          else reject(new Error('Image decoding failed'));
        },
      );
    };
    image.onerror = () => {
      cleanup();
      reject(new Error('Image decoding failed'));
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    image.src = url;
  });
}

export function useRoundMedia(quizId: string, visitId: string, roundId?: string) {
  const [requestManifest] = usePrepareRoundMediaMutation();
  const [state, setState] = useState<MediaPreparation>(empty);
  const resources = useRef<MediaResources>({
    controller: null,
    assets: new Map(),
    ready: false,
    pending: null,
  });
  useEffect(() => {
    const current = resources.current;
    return () => {
      current.controller?.abort();
      current.controller = null;
      for (const asset of current.assets.values()) URL.revokeObjectURL(asset.url);
      current.assets.clear();
      current.ready = false;
      current.pending = null;
    };
  }, [roundId]);

  const prepare = useCallback(async (): Promise<boolean> => {
    if (!roundId) return false;
    const current = resources.current;
    if (current.ready) return true;
    if (current.pending) return current.pending;
    const controller = new AbortController();
    current.controller = controller;
    setState({ ...empty, roundId, status: 'loading' });
    const timeout = window.setTimeout(() => controller.abort(), 180000);
    const task = async (): Promise<boolean> => {
      try {
        const manifest = await requestManifest({
          quiz_id: quizId,
          visit_id: visitId,
          round_id: roundId,
        }).unwrap();
        if (controller.signal.aborted || manifest.round_id !== roundId)
          throw new Error('Round media unavailable');
        const media = [...new Map(manifest.media.map((asset) => [asset.id, asset])).values()];
        setState({
          ...empty,
          roundId,
          status: 'loading',
          total: media.length,
          loaded: media.filter((asset) => current.assets.has(asset.id)).length,
        });
        const pending = media.filter((asset) => !current.assets.has(asset.id));
        let position = 0;
        const worker = async (): Promise<void> => {
          try {
            while (position < pending.length) {
              if (controller.signal.aborted) throw new Error('Media loading aborted');
              const asset = pending[position++];
              const response = await fetch(asset.url, {
                credentials: 'omit',
                signal: controller.signal,
              });
              if (!response.ok) throw new Error('Media download failed');
              const blob = await response.blob();
              if (asset.size_bytes !== undefined && blob.size !== asset.size_bytes)
                throw new Error('Incomplete media download');
              const url = URL.createObjectURL(blob);
              try {
                if (asset.content_type.startsWith('image/'))
                  await decodeImage(url, controller.signal);
                if (controller.signal.aborted) throw new Error('Media loading aborted');
                current.assets.set(asset.id, {
                  id: asset.id,
                  content_type: asset.content_type,
                  url,
                });
                setState((previous) =>
                  previous.roundId === roundId
                    ? { ...previous, loaded: previous.loaded + 1 }
                    : previous,
                );
              } catch (error) {
                URL.revokeObjectURL(url);
                throw error;
              }
            }
          } catch (error) {
            controller.abort();
            throw error;
          }
        };
        const results = await Promise.allSettled(
          Array.from({ length: Math.min(2, pending.length) }, worker),
        );
        if (results.some((result) => result.status === 'rejected') || controller.signal.aborted)
          throw new Error('Media preparation failed');
        current.ready = true;
        setState({
          roundId,
          status: 'ready',
          total: media.length,
          loaded: media.length,
          error: '',
          assets: Object.fromEntries(current.assets),
        });
        return true;
      } catch (error) {
        if (current.controller === controller)
          setState((previous) => ({
            ...previous,
            roundId,
            status: 'error',
            error:
              error && typeof error === 'object' && 'status' in error
                ? errorMessage(error)
                : 'Не удалось загрузить все файлы раунда. Проверьте соединение и повторите. Уже загруженные файлы сохранятся.',
          }));
        return false;
      } finally {
        window.clearTimeout(timeout);
        if (current.controller === controller) current.pending = null;
      }
    };
    current.pending = task();
    return current.pending;
  }, [quizId, visitId, roundId, requestManifest]);
  return { ...(state.roundId === roundId ? state : empty), prepare };
}
