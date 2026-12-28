import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { errorMessage } from '@/api/client';
import { getSkillOverview } from '@/api/endpoints';
import type { SkillOverviewResponse } from '@/api/contracts';

/** Last overview per skill so overview + subpages render cached content on the first frame. */
const overviewCache = new Map<string, SkillOverviewResponse>();

export function cachedSkillOverview(skillId: string): SkillOverviewResponse | null {
  return skillId ? overviewCache.get(skillId) ?? null : null;
}

export function storeSkillOverview(skillId: string, overview: SkillOverviewResponse): void {
  if (skillId) overviewCache.set(skillId, overview);
}

export type SkillOverviewLoadState = 'loading' | 'ready' | 'error';

export interface SkillOverviewState {
  overview: SkillOverviewResponse | null;
  /** Update local state and keep the shared cache in sync (optimistic saves). */
  updateOverview: (
    updater: (prev: SkillOverviewResponse | null) => SkillOverviewResponse | null,
  ) => void;
  loadState: SkillOverviewLoadState;
  setLoadState: React.Dispatch<React.SetStateAction<SkillOverviewLoadState>>;
  loadError: string | null;
  setLoadError: React.Dispatch<React.SetStateAction<string | null>>;
  hadCachedOnMount: boolean;
  load: () => Promise<void>;
}

/**
 * Shared skill overview fetch/cache used by the overview page and its Focus/Logs/Plan subpages.
 * Refetches quietly on focus; failures keep cached content on screen.
 */
export function useSkillOverview(skillId: string): SkillOverviewState {
  /* Freeze the cache lookup at mount: later renders must NOT re-read the cache (load() writes
     to it, which used to flip the reveal guard and leave first-open content stuck at opacity 0). */
  const [hadCachedOnMount] = useState(() => Boolean(skillId && overviewCache.has(skillId)));
  const [overview, setOverviewState] = useState<SkillOverviewResponse | null>(() =>
    cachedSkillOverview(skillId),
  );
  const [loadState, setLoadState] = useState<SkillOverviewLoadState>(() =>
    skillId ? (hadCachedOnMount ? 'ready' : 'loading') : 'error',
  );
  const [loadError, setLoadError] = useState<string | null>(() =>
    skillId ? null : 'We could not find that skill.',
  );

  const updateOverview = useCallback<SkillOverviewState['updateOverview']>(
    (updater) => {
      setOverviewState((prev) => {
        const next = updater(prev);
        if (next && skillId) overviewCache.set(skillId, next);
        return next;
      });
    },
    [skillId],
  );

  const load = useCallback(async () => {
    if (!skillId) return;
    try {
      const res = await getSkillOverview(skillId);
      overviewCache.set(skillId, res);
      setOverviewState(res);
      setLoadError(null);
      setLoadState('ready');
    } catch (err) {
      setLoadError(errorMessage(err));
      /* Keep showing cached content if a quiet refresh fails; only a cold load shows the error. */
      setLoadState((prev) => (prev === 'ready' ? 'ready' : 'error'));
    }
  }, [skillId]);

  useFocusEffect(
    useCallback(() => {
      /* Subpages (focus/plan) write saves straight into the shared cache; pull it before the
         quiet network refresh so coming Back shows the new values on the very first frame. */
      const cached = cachedSkillOverview(skillId);
      if (cached) {
        setOverviewState(cached);
        setLoadState('ready');
        setLoadError(null);
      }
      void load();
    }, [skillId, load]),
  );

  return {
    overview,
    updateOverview,
    loadState,
    setLoadState,
    loadError,
    setLoadError,
    hadCachedOnMount,
    load,
  };
}
