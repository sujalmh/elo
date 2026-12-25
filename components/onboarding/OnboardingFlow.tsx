'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  API,
  PAGES,
  type CrewSummary,
  type OnboardingCompleteRequest,
  type OnboardingCompleteResponse,
  type OnboardingPlanInput,
  type OnboardingProposal,
  type Profile,
} from '@/lib/contracts';
import { isOllieLang } from '@/lib/domain/types';
import { Owl } from '@/components/brand/Owl';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite, Rosette, Star4 } from '@/components/brand/Motifs';
import { Button } from '@/components/ui/Button';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { fallbackSkillLook, skillTheme } from '@/components/skills/skillTheme';
import { OllieComposer } from '@/components/ollie/OllieComposer';
import { OllieThread } from '@/components/ollie/OllieThread';
import { useOllieAudio } from '@/components/ollie/useOllieAudio';
import {
  parseStoredOnboardingDraft,
  useOllieThread,
  type OllieFallbackInput,
  type OllieFallbackResult,
} from '@/components/ollie/useOllieThread';
import {
  MAX_SKILLS,
  QUICK_SKILLS,
  defaultProposal,
  extractProposalLocally,
  fallbackSuggestions,
  sanitizePlan,
} from '@/components/ollie/onboardingFallback';
import { CrewGate } from './CrewGate';
import { ShelfCard } from './ShelfCard';
import styles from './OnboardingFlow.module.css';

export interface OnboardingFlowProps {
  initialProfile: Profile;
  initialCrew: CrewSummary | null;
  joinCode: string | null;
  /** Dev preview: never calls APIs (local skill extraction; Start shows a completion state). */
  preview?: boolean;
  /** Preview only: jump past the Crew gate straight to the chat. */
  startAtChat?: boolean;
}

const DRAFT_KEY = 'elo-onboarding-chat-draft';

const GREETING =
  "What do you want to get better at? Name one skill or a few — we'll build your shelf.";

const DAY_SHORT: ReadonlyArray<{ index: number; short: string }> = [
  { index: 1, short: 'Mon' },
  { index: 2, short: 'Tue' },
  { index: 3, short: 'Wed' },
  { index: 4, short: 'Thu' },
  { index: 5, short: 'Fri' },
  { index: 6, short: 'Sat' },
  { index: 0, short: 'Sun' },
];

function planSummary(plan: OnboardingProposal['plan']): string {
  const days = DAY_SHORT.filter((day) => plan.daysOfWeek[day.index] === true).map((day) => day.short);
  const dayText = days.length === 7 ? 'every day' : days.length === 0 ? 'no days yet' : days.join(', ');
  const h = Math.floor(plan.minutesTarget);
  const [hh, mm] = plan.preferredTime.split(':');
  const hour = Number(hh);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour < 12 ? 'am' : 'pm';
  const timeText = `${h12}:${mm} ${ampm}`;
  return `${h} min on ${dayText}, around ${timeText}.`;
}

function readApiErrorMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/**
 * Conversational onboarding:
 * 1. Crew gate (preserved create/join flow) — skipped when the user already has a Crew.
 * 2. Inline Ollie chat that builds a live "Your shelf" proposal (skills + plan),
 *    with a local extraction fallback when the chat API is unavailable.
 */
export function OnboardingFlow({
  initialProfile,
  initialCrew,
  joinCode,
  preview = false,
  startAtChat = false,
}: OnboardingFlowProps) {
  const router = useRouter();
  const audio = useOllieAudio();

  // In dev preview, `?step=chat` passes the fixture Crew so the gate is skipped.
  const [crew, setCrew] = useState<CrewSummary | null>(initialCrew);
  const [proposal, setProposal] = useState<OnboardingProposal>(() => defaultProposal());
  const [hydrated, setHydrated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [completedPreview, setCompletedPreview] = useState(false);

  const hydratedRef = useRef(false);
  const submittingRef = useRef(false);
  const completedRef = useRef(false);

  const handleFallback = useCallback((input: OllieFallbackInput): OllieFallbackResult => {
    const result = extractProposalLocally(input.proposal, input.text);
    return {
      reply: result.reply,
      suggestions: fallbackSuggestions(result.added, result.proposal.skills.length),
      proposal: result.proposal,
    };
  }, []);

  const thread = useOllieThread({
    surface: 'onboarding',
    proposal,
    preview,
    onProposal: setProposal,
    onAudio: (url) => audio.play(url),
    onFallback: handleFallback,
  });
  const { resetThread } = thread;

  /* ---------- Restore draft once on mount ---------- */
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    let restoredMessages = false;
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY);
      const draft = parseStoredOnboardingDraft(raw);
      if (draft) {
        if (draft.messages.length > 0) {
          resetThread({ messages: draft.messages, suggestions: [] });
          restoredMessages = true;
        }
        if (draft.proposal) {
          setProposal({ ...defaultProposal(), ...draft.proposal, plan: sanitizePlan(draft.proposal.plan) });
        }
      }
    } catch {
      // Storage unavailable — start fresh.
    }
    if (!restoredMessages) {
      resetThread({ suggestions: [...QUICK_SKILLS] });
    }
    setHydrated(true);
  }, [resetThread]);

  /* ---------- Persist draft (messages + proposal) ---------- */
  useEffect(() => {
    if (!hydrated || completedRef.current || completedPreview) return;
    if (thread.messages.length === 0 && proposal.skills.length === 0) return;
    try {
      window.localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ messages: thread.messages, proposal }),
      );
    } catch {
      // Storage full/private mode — the flow still works in memory.
    }
  }, [hydrated, completedPreview, thread.messages, proposal]);

  /* ---------- Start practising ---------- */
  const handleStart = useCallback(async () => {
    if (submittingRef.current || completedRef.current) return;

    const seen = new Set<string>();
    const skillsPayload: NonNullable<OnboardingCompleteRequest['skills']> = [];
    for (const skill of proposal.skills) {
      const name = skill.name.trim().slice(0, 60);
      if (name.length < 2) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const entry: { name: string; declaredLevel: OnboardingProposal['skills'][number]['declaredLevel']; focusMilestone?: string } = {
        name,
        declaredLevel: skill.declaredLevel,
      };
      const focus = skill.focus?.trim();
      if (focus && focus.length > 0) entry.focusMilestone = focus.slice(0, 300);
      skillsPayload.push(entry);
      if (skillsPayload.length >= MAX_SKILLS) break;
    }
    if (skillsPayload.length === 0) return;

    if (preview) {
      audio.stop();
      setCompletedPreview(true);
      return;
    }

    const cleanPlan = sanitizePlan(proposal.plan);
    const plan: OnboardingPlanInput = {
      daysOfWeek: cleanPlan.daysOfWeek.map(Boolean),
      minutesTarget: cleanPlan.minutesTarget,
      preferredTime: cleanPlan.preferredTime,
    };
    const cueAfter = cleanPlan.cueAfter?.trim();
    if (cueAfter) plan.cueAfter = cueAfter.slice(0, 80);
    const cuePlace = cleanPlan.cuePlace?.trim();
    if (cuePlace) plan.cuePlace = cuePlace.slice(0, 80);

    const ollieLang = isOllieLang(initialProfile.ollieLang) ? initialProfile.ollieLang : 'en-IN';

    const payload: OnboardingCompleteRequest = { skills: skillsPayload, plan, ollieLang };

    submittingRef.current = true;
    setSubmitting(true);
    setStartError(null);
    audio.stop();

    try {
      const res = await fetch(API.onboarding.complete, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        const serverMessage = readApiErrorMessage(body);
        submittingRef.current = false;
        setSubmitting(false);
        setStartError(serverMessage ?? "Couldn't save your shelf just now. Try again in a moment.");
        return;
      }
      const data = body as Partial<OnboardingCompleteResponse> | null;
      const nextPath =
        data && typeof data.nextPath === 'string' && data.nextPath.startsWith('/')
          ? data.nextPath
          : PAGES.today;
      completedRef.current = true;
      try {
        window.localStorage.removeItem(DRAFT_KEY);
      } catch {
        // Ignore storage errors on the way out.
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      submittingRef.current = false;
      setSubmitting(false);
      setStartError("Couldn't reach Elo. Check your connection and try again.");
    }
  }, [audio, initialProfile.ollieLang, preview, proposal, router]);

  /* ================================================================ */
  /* Crew gate                                                         */
  /* ================================================================ */
  if (!crew) {
    return (
      <CrewGate
        preview={preview}
        joinCode={joinCode}
        onCrewReady={(next) => {
          setCrew(next);
        }}
      />
    );
  }

  /* ================================================================ */
  /* Shelf setup — Ollie chat + live proposal                          */
  /* ================================================================ */
  return (
    <div className={styles.screen}>
      <div className={styles.screenDecor} aria-hidden="true">
        <Star4 className={styles.decorStarA} />
        <Star4 className={styles.decorStarB} />
        <Rosette className={styles.decorRosette} />
        <Kite className={styles.decorKite} />
      </div>

      <main className={styles.column}>
        <header className={styles.topbar}>
          <Wordmark tone="ink" />
          {preview ? <span className={styles.previewBadge}>Preview mode</span> : null}
        </header>

        <div className={styles.hero}>
          <div className={styles.heroOwl} aria-hidden="true">
            <Owl variant="hero" title="" className={styles.heroOwlSvg} />
          </div>
          <div className={styles.heroText}>
            <h1 className={styles.title}>Build your shelf</h1>
            <p className={styles.lede}>
              Tell Ollie what you want to get better at. Name one skill or a few, then set your practice
              rhythm.
            </p>
          </div>
        </div>

        {completedPreview ? (
          <section className={styles.doneCard} data-testid="onboarding-complete" aria-live="polite">
            <div className={styles.doneOwl} aria-hidden="true">
              <Owl variant="hero" title="" className={styles.doneOwlSvg} />
            </div>
            <h2 className={styles.doneTitle}>Shelf saved (preview)</h2>
            <p className={styles.doneBody}>
              This is a preview, so nothing was saved to your account. Your shelf would be ready with{' '}
              {planSummary(sanitizePlan(proposal.plan))}
            </p>
            <ul className={styles.doneList}>
              {proposal.skills.map((skill, index) => {
                const look = fallbackSkillLook(skill.name);
                const visual = skillTheme(look.themeKey);
                return (
                  <li key={`${skill.name}-${index}`} className={styles.doneSkill}>
                    <span
                      className={styles.doneSkillGlyph}
                      style={{ background: visual.soft }}
                      aria-hidden="true"
                    >
                      <SkillGlyph icon={look.icon} />
                    </span>
                    {skill.name}
                  </li>
                );
              })}
            </ul>
            <Button variant="secondary" size="md" onClick={() => setCompletedPreview(false)}>
              Adjust your shelf
            </Button>
          </section>
        ) : (
          <>
            <section className={styles.chatCard} data-testid="onboarding-chat" aria-label="Chat with Ollie">
              <div className={styles.chatHead}>
                <span className={styles.chatOwl} aria-hidden="true">
                  <Owl variant="stamp" title="" className={styles.chatOwlSvg} />
                </span>
                <div>
                  <p className={styles.chatName}>Ollie</p>
                  <p className={styles.chatSub}>Building your shelf with you</p>
                </div>
              </div>

              <OllieThread
                greeting={GREETING}
                messages={thread.messages}
                suggestions={thread.suggestions}
                sending={thread.sending}
                onSuggestion={(text) => void thread.sendMessage(text)}
                audio={audio}
                suggestionTestId="onboarding-suggestion"
                suggestionGlyphs
              />

              <OllieComposer
                onSend={(text) => void thread.sendMessage(text)}
                sending={thread.sending}
                languageCode={initialProfile.ollieLang ?? 'en-IN'}
                ids={{ input: 'onboarding-input', send: 'onboarding-send', mic: 'onboarding-mic' }}
                placeholder="Say a skill, or tell Ollie what you want to learn…"
                inputAriaLabel="Tell Ollie what you want to get better at"
                voiceDisabled={preview}
                voiceUnavailableMessage="Voice input is off in preview mode. Type below instead."
                sendTone="quiet"
              />
              {thread.sending ? (
                <span className="sr-only" role="status">
                  Ollie is thinking…
                </span>
              ) : null}
            </section>

            <ShelfCard
              proposal={proposal}
              onChange={(next) => {
                setStartError(null);
                setProposal(next);
              }}
              onStart={() => void handleStart()}
              submitting={submitting}
              startError={startError}
              preview={preview}
            />
          </>
        )}
      </main>
    </div>
  );
}
