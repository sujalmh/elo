import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { errorMessage } from '@/api/client';
import { useT } from '@/i18n/I18nProvider';
import { cheerProof, witnessProof } from '@/api/endpoints';
import type { CrewOverviewResponse, FeedItem } from '@/api/contracts';

/** Last crew overview per Crew id: shared by Today's Crew block and the Crew tab. */
const crewOverviewCache = new Map<string, CrewOverviewResponse>();

export function getCachedCrewOverview(crewId: string | null | undefined): CrewOverviewResponse | null {
  if (!crewId) return null;
  const cached = crewOverviewCache.get(crewId) ?? null;
  return cached && cached.crew.id === crewId ? cached : null;
}

export function storeCrewOverview(overview: CrewOverviewResponse): void {
  if (overview?.crew?.id) crewOverviewCache.set(overview.crew.id, overview);
}

export type CrewWitnessAction =
  | { action: 'vouch' }
  | { action: 'flag'; reason: 'fake' | 'irrelevant' | 'unsafe' | 'other' };

export interface CrewInteractions {
  cheeringId: string | null;
  witnessBusyId: string | null;
  actionError: string | null;
  cheer: (proofId: string) => void;
  vouch: (proofId: string) => void;
  flag: (item: FeedItem) => void;
}

/**
 * Cheer / Vouch / Flag interactions shared by the Crew tab and Today's Crew block.
 * Writes the updated overview (and shared cache) after a cheer; witness actions reload
 * through `onChanged` so server flags/vouches land everywhere.
 */
export function useCrewInteractions(
  setOverview: React.Dispatch<React.SetStateAction<CrewOverviewResponse | null>>,
  onChanged: () => Promise<void> | void,
): CrewInteractions {
  const t = useT();
  const [cheeringId, setCheeringId] = useState<string | null>(null);
  const [witnessBusyId, setWitnessBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const cheeringRef = useRef(false);
  const witnessRef = useRef(false);

  const cheer = useCallback(
    (proofId: string) => {
      if (cheeringRef.current) return;
      cheeringRef.current = true;
      setActionError(null);
      setCheeringId(proofId);
      void (async () => {
        try {
          const res = await cheerProof(proofId);
          setOverview((prev) => {
            if (!prev || !prev.feed) return prev;
            const next: CrewOverviewResponse = {
              ...prev,
              feed: prev.feed.map((item) =>
                item.proofId === proofId
                  ? {
                      ...item,
                      cheerCount: res.cheerCount,
                      cheeredByMe: res.cheeredByMe,
                      canCheer: !res.cheeredByMe && item.canCheer,
                    }
                  : item,
              ),
            };
            storeCrewOverview(next);
            return next;
          });
        } catch (err) {
          setActionError(errorMessage(err));
        } finally {
          cheeringRef.current = false;
          setCheeringId(null);
        }
      })();
    },
    [setOverview],
  );

  const witness = useCallback(
    (proofId: string, action: CrewWitnessAction) => {
      if (witnessRef.current) return;
      witnessRef.current = true;
      setActionError(null);
      setWitnessBusyId(proofId);
      void (async () => {
        try {
          await witnessProof(proofId, action);
          await onChanged();
        } catch (err) {
          setActionError(errorMessage(err));
        } finally {
          witnessRef.current = false;
          setWitnessBusyId(null);
        }
      })();
    },
    [onChanged],
  );

  const vouch = useCallback(
    (proofId: string) => {
      witness(proofId, { action: 'vouch' });
    },
    [witness],
  );

  const flag = useCallback(
    (item: FeedItem) => {
      Alert.alert(
        t('Flag this proof?'),
        t('Flags are for proofs that look fake, off-topic or unsafe. Enough flags void a proof.'),
        [
          { text: t('Cancel'), style: 'cancel' },
          { text: t('Fake'), onPress: () => witness(item.proofId, { action: 'flag', reason: 'fake' }) },
          { text: t('Irrelevant'), onPress: () => witness(item.proofId, { action: 'flag', reason: 'irrelevant' }) },
          { text: t('Unsafe'), style: 'destructive', onPress: () => witness(item.proofId, { action: 'flag', reason: 'unsafe' }) },
        ],
      );
    },
    [t, witness],
  );

  return { cheeringId, witnessBusyId, actionError, cheer, vouch, flag };
}
