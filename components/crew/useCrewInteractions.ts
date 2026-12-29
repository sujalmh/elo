'use client';

import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  API,
  type CheerResponse,
  type CrewOverviewResponse,
  type FeedItem,
  type FlagReason,
  type WitnessRequest,
  type WitnessResponse,
} from '@/lib/contracts';

export interface UseCrewInteractionsOptions {
  overview: CrewOverviewResponse | null;
  setOverview: Dispatch<SetStateAction<CrewOverviewResponse | null>>;
  /** Dev preview: apply actions locally without calling the API. */
  preview?: boolean;
  /** Reload the overview after a live witness action so flags and vouches land everywhere. */
  onRefresh?: () => Promise<void> | void;
  cheerErrorMessage?: string;
  actionErrorMessage?: string;
}

export interface CrewInteractions {
  cheeringId: string | null;
  witnessBusyId: string | null;
  actionError: string | null;
  clearActionError: () => void;
  /** Proof waiting for a flag reason in the confirmation dialog. */
  flagTarget: FeedItem | null;
  cheer: (proofId: string) => void;
  vouch: (proofId: string) => void;
  requestFlag: (item: FeedItem) => void;
  cancelFlag: () => void;
  confirmFlag: (reason: FlagReason) => void;
}

const DEFAULT_CHEER_ERROR = "We couldn't send your cheer. Try again.";
const DEFAULT_ACTION_ERROR = "We couldn't save that. Try again.";

/**
 * Shared Crew Cheer / Vouch / Flag interactions for Today's Crew teaser and the Crew screen.
 * Live cheer writes the updated counts into the local overview; witness actions POST and
 * refresh. Preview mode patches the overview locally so QA fixtures respond without a backend.
 */
export function useCrewInteractions({
  overview,
  setOverview,
  preview = false,
  onRefresh,
  cheerErrorMessage = DEFAULT_CHEER_ERROR,
  actionErrorMessage = DEFAULT_ACTION_ERROR,
}: UseCrewInteractionsOptions): CrewInteractions {
  const [cheeringId, setCheeringId] = useState<string | null>(null);
  const [witnessBusyId, setWitnessBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [flagTarget, setFlagTarget] = useState<FeedItem | null>(null);
  const cheeringRef = useRef(false);
  const witnessRef = useRef(false);

  const clearActionError = useCallback(() => setActionError(null), []);

  const patchFeed = useCallback(
    (proofId: string, patch: Partial<FeedItem>) => {
      setOverview((prev) => {
        if (!prev || !prev.feed) return prev;
        return {
          ...prev,
          feed: prev.feed.map((entry) =>
            entry.proofId === proofId ? { ...entry, ...patch } : entry,
          ),
        };
      });
    },
    [setOverview],
  );

  const cheer = useCallback(
    (proofId: string) => {
      if (cheeringRef.current) return;
      const current = overview?.feed?.find((item) => item.proofId === proofId) ?? null;
      if (!current) return;
      setActionError(null);
      if (preview) {
        const nextCheered = !current.cheeredByMe;
        patchFeed(proofId, {
          cheeredByMe: nextCheered,
          cheerCount: Math.max(0, current.cheerCount + (nextCheered ? 1 : -1)),
        });
        return;
      }
      if (!current.canCheer) return;
      cheeringRef.current = true;
      setCheeringId(proofId);
      void (async () => {
        try {
          const res = await fetch(API.proofs.cheer(proofId), { method: 'POST' });
          const data = (await res.json().catch(() => null)) as
            | (Partial<CheerResponse> & { error?: { message?: string } })
            | null;
          if (!res.ok || !data || data.ok !== true || typeof data.cheerCount !== 'number') {
            setActionError(data?.error?.message || cheerErrorMessage);
            return;
          }
          patchFeed(proofId, {
            cheerCount: data.cheerCount,
            cheeredByMe: data.cheeredByMe === true,
            canCheer: data.cheeredByMe !== true && current.canCheer,
          });
        } catch {
          setActionError(cheerErrorMessage);
        } finally {
          cheeringRef.current = false;
          setCheeringId(null);
        }
      })();
    },
    [cheerErrorMessage, overview, patchFeed, preview],
  );

  const witness = useCallback(
    (proofId: string, body: WitnessRequest) => {
      if (witnessRef.current) return;
      witnessRef.current = true;
      setWitnessBusyId(proofId);
      setActionError(null);
      void (async () => {
        try {
          if (preview) {
            if (body.action === 'vouch') {
              patchFeed(proofId, {
                myWitnessAction: 'vouch',
                vouchedByDisplayName: 'You',
                canVouch: false,
                canFlag: false,
              });
            } else {
              patchFeed(proofId, { myWitnessAction: 'flag', canVouch: false, canFlag: false });
            }
            return;
          }
          const res = await fetch(API.proofs.witness(proofId), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const data = (await res.json().catch(() => null)) as
            | (Partial<WitnessResponse> & { error?: { message?: string } })
            | null;
          if (!res.ok || !data || data.ok !== true) {
            setActionError(data?.error?.message || actionErrorMessage);
            return;
          }
          await onRefresh?.();
        } catch {
          setActionError(actionErrorMessage);
        } finally {
          witnessRef.current = false;
          setWitnessBusyId(null);
        }
      })();
    },
    [actionErrorMessage, onRefresh, patchFeed, preview],
  );

  const vouch = useCallback((proofId: string) => witness(proofId, { action: 'vouch' }), [witness]);

  const requestFlag = useCallback((item: FeedItem) => {
    if (witnessRef.current) return;
    setActionError(null);
    setFlagTarget(item);
  }, []);

  const cancelFlag = useCallback(() => {
    if (witnessRef.current) return;
    setFlagTarget(null);
  }, []);

  const confirmFlag = useCallback(
    (reason: FlagReason) => {
      const target = flagTarget;
      if (!target) return;
      setFlagTarget(null);
      witness(target.proofId, { action: 'flag', reason });
    },
    [flagTarget, witness],
  );

  return {
    cheeringId,
    witnessBusyId,
    actionError,
    clearActionError,
    flagTarget,
    cheer,
    vouch,
    requestFlag,
    cancelFlag,
    confirmFlag,
  };
}
