'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  API,
  PAGES,
  type CrewSummary,
  type OnboardingCompleteRequest,
  type OnboardingCompleteResponse,
  type OnboardingProposal,
  type Profile,
  type UpdatePlanRequest,
} from '@/lib/contracts';
import { isOllieLang } from '@/lib/domain/types';
import { useAppLanguage, useProfileLanguage } from '@/lib/i18n/LanguageProvider';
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
import { AppLanguagePicker } from './AppLanguagePicker';
import { CrewGate } from './CrewGate';
import { ShelfCard } from './ShelfCard';
import {
  buildIfThenText,
  cleanSkillPlan,
  formatScheduleSummary,
  planInputFrom,
  planKey,
  plansEqual,
  resolveSkillPlan,
  skillSlug,
  type SkillPlan,
} from './schedule';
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
const PLANS_KEY = 'elo-onboarding-skill-plans';

const GREETING =
  "What do you want to get better at? Name one skill or a few.";

type OnboardingSkillPayload = NonNullable<OnboardingCompleteRequest['skills']>[number];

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
  const { language } = useAppLanguage();
  useProfileLanguage(initialProfile.ollieLang);

  // In dev preview, `?step=chat` passes the fixture Crew so the gate is skipped.
  const [crew, setCrew] = useState<CrewSummary | null>(initialCrew);
  const [proposal, setProposal] = useState<OnboardingProposal>(() => defaultProposal());
  const [hydrated, setHydrated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [completedPreview, setCompletedPreview] = useState(false);
  /** Per-skill schedule overrides keyed by `planKey(skill.name)`; missing = default schedule. */
  const [skillPlans, setSkillPlans] = useState<Record<string, SkillPlan>>({});

  const hydratedRef = useRef(false);
  const submittingRef = useRef(false);
  const completedRef = useRef(false);

  const planFor = useCallback(
    (name: string): SkillPlan => resolveSkillPlan(name, skillPlans, proposal.plan),
    [proposal.plan, skillPlans],
  );

  const handleSkillPlanChange = useCallback((name: string, next: SkillPlan) => {
    setSkillPlans((prev) => ({ ...prev, [planKey(name)]: cleanSkillPlan(next) }));
    setStartError(null);
  }, []);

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
      const rawPlans = window.localStorage.getItem(PLANS_KEY);
      if (rawPlans) {
        const parsed = JSON.parse(rawPlans) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const restored: Record<string, SkillPlan> = {};
          for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof key !== 'string' || key.trim() === '') continue;
            if (!value || typeof value !== 'object') continue;
            restored[planKey(key)] = cleanSkillPlan(value as Partial<SkillPlan>);
          }
          setSkillPlans(restored);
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

  /* ---------- Drop schedules for skills no longer on the shelf ---------- */
  useEffect(() => {
    if (!hydrated) return;
    setSkillPlans((prev) => {
      const names = new Set(proposal.skills.slice(0, MAX_SKILLS).map((skill) => planKey(skill.name)));
      const entries = Object.entries(prev);
      const kept = entries.filter(([key]) => names.has(key));
      if (kept.length === entries.length) return prev;
      return Object.fromEntries(kept);
    });
  }, [hydrated, proposal.skills]);

  /* ---------- Persist draft (messages + proposal + per-skill schedules) ---------- */
  useEffect(() => {
    if (!hydrated || completedRef.current || completedPreview) return;
    try {
      if (Object.keys(skillPlans).length === 0) {
        window.localStorage.removeItem(PLANS_KEY);
      } else {
        window.localStorage.setItem(PLANS_KEY, JSON.stringify(skillPlans));
      }
    } catch {
      // Storage full/private mode — schedules still live in memory.
    }
  }, [hydrated, completedPreview, skillPlans]);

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
    const skillsPayload: OnboardingSkillPayload[] = [];
    for (const skill of proposal.skills) {
      const name = skill.name.trim().slice(0, 60);
      if (name.length < 2) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const entry: OnboardingSkillPayload = {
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

    // Per-skill schedules: the schedule negotiated with Ollie applies by default; a skill
    // manually edited in the shelf keeps its own override. Top-level plan = first skill's
    // schedule; any later skill whose schedule differs gets its own PATCH /api/plan.
    const skillSchedules = skillsPayload.map((skill) => planFor(skill.name));
    const firstSchedule = skillSchedules[0];
    const plan = planInputFrom(firstSchedule);

    const ollieLang = isOllieLang(language) ? language : 'en-IN';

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
        setStartError(serverMessage ?? "Couldn't save your shelf. Try again in a moment.");
        return;
      }
      const data = body as Partial<OnboardingCompleteResponse> | null;
      const nextPath =
        data && typeof data.nextPath === 'string' && data.nextPath.startsWith('/')
          ? data.nextPath
          : PAGES.today;

      // Skills whose own schedule differs from the first skill's shared plan.
      const overrides: Array<{ skill: OnboardingSkillPayload; plan: SkillPlan }> = [];
      for (let index = 1; index < skillsPayload.length; index += 1) {
        if (!plansEqual(skillSchedules[index], firstSchedule)) {
          overrides.push({ skill: skillsPayload[index], plan: skillSchedules[index] });
        }
      }

      if (overrides.length > 0) {
        // Persisted skill ids: prefer the complete response, else read bootstrap once.
        const idByKey = new Map<string, string>();
        const collect = (list: unknown) => {
          if (!Array.isArray(list)) return;
          for (const entry of list) {
            if (!entry || typeof entry !== 'object') continue;
            const id = (entry as { id?: unknown }).id;
            const name = (entry as { name?: unknown }).name;
            if (typeof id === 'string' && id && typeof name === 'string' && name) {
              const key = planKey(name);
              if (!idByKey.has(key)) idByKey.set(key, id);
            }
          }
        };
        collect(data?.skills);
        if (overrides.some(({ skill }) => !idByKey.has(planKey(skill.name)))) {
          try {
            const bootRes = await fetch(API.bootstrap, { credentials: 'same-origin', cache: 'no-store' });
            if (bootRes.ok) {
              const bootBody = (await bootRes.json().catch(() => null)) as { skills?: unknown } | null;
              collect(bootBody?.skills);
            }
          } catch {
            // Missing ids are reported below (Retry re-runs the flow).
          }
        }

        for (const { skill, plan: schedule } of overrides) {
          const skillId = idByKey.get(planKey(skill.name));
          if (!skillId) {
            submittingRef.current = false;
            setSubmitting(false);
            setStartError(
              `Your shelf is saved, but we couldn't find ${skill.name} to save its own schedule. Tap Retry.`,
            );
            return;
          }
          const clean = cleanSkillPlan(schedule);
          const patch: UpdatePlanRequest = {
            skillId,
            daysOfWeek: clean.daysOfWeek.map(Boolean),
            minutesTarget: clean.minutesTarget,
            preferredTime: clean.preferredTime,
            ifThenText: buildIfThenText(skill.name, clean),
          };
          const cueAfter = clean.cueAfter?.trim();
          if (cueAfter) patch.cueAfter = cueAfter.slice(0, 80);
          const cuePlace = clean.cuePlace?.trim();
          if (cuePlace) patch.cuePlace = cuePlace.slice(0, 80);

          const patchRes = await fetch(API.plan, {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          });
          let patchBody: unknown = null;
          try {
            patchBody = await patchRes.json();
          } catch {
            patchBody = null;
          }
          if (!patchRes.ok) {
            const serverMessage = readApiErrorMessage(patchBody);
            submittingRef.current = false;
            setSubmitting(false);
            setStartError(
              `${skill.name}'s schedule didn't save${serverMessage ? `: ${serverMessage}` : ''}. Your shelf is saved. Tap Retry to finish.`,
            );
            return;
          }
        }
      }

      completedRef.current = true;
      try {
        window.localStorage.removeItem(DRAFT_KEY);
        window.localStorage.removeItem(PLANS_KEY);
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
  }, [audio, language, planFor, preview, proposal, router]);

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
          <div className={styles.topbarTools}>
            <AppLanguagePicker preview={preview} tone="ink" testId="onboarding-language" />
            {preview ? <span className={styles.previewBadge}>Preview mode</span> : null}
          </div>
        </header>

        <div className={styles.hero}>
          <div className={styles.heroOwl} aria-hidden="true">
            <Owl variant="hero" title="" className={styles.heroOwlSvg} />
          </div>
          <div className={styles.heroText}>
            <h1 className={styles.title}>Build your shelf</h1>
            <p className={styles.lede}>
              Tell Ollie what you want to get better at. Name one skill or a few, then set each
              skill&apos;s own practice rhythm.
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
              This is a preview, so nothing was saved to your account. Your shelf would be ready with
              its own schedule for each skill:
            </p>
            <ul className={styles.doneList} aria-label="Skills and their schedules">
              {proposal.skills.slice(0, MAX_SKILLS).map((skill, index) => {
                const look = fallbackSkillLook(skill.name);
                const visual = skillTheme(look.themeKey);
                const slug = skillSlug(skill.name);
                return (
                  <li key={`${skill.name}-${index}`} className={styles.doneSkillRow}>
                    <span className={styles.doneSkill}>
                      <span
                        className={styles.doneSkillGlyph}
                        style={{ background: visual.soft }}
                        aria-hidden="true"
                      >
                        <SkillGlyph icon={look.icon} />
                      </span>
                      {skill.name}
                    </span>
                    <span className={styles.doneMeta} data-testid={`onboarding-done-schedule-${slug}`}>
                      {formatScheduleSummary(planFor(skill.name))}
                    </span>
                  </li>
                );
              })}
            </ul>
            <Button variant="secondary" size="md" onClick={() => setCompletedPreview(false)}>
              Adjust your shelf
            </Button>
          </section>
        ) : (
          <div className={styles.flowGrid}>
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
                ids={{ input: 'onboarding-input', send: 'onboarding-send', mic: 'onboarding-mic' }}
                placeholder="Name a skill…"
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
              planFor={planFor}
              onSkillPlanChange={handleSkillPlanChange}
              onChange={(next) => {
                setStartError(null);
                setProposal(next);
              }}
              onStart={() => void handleStart()}
              submitting={submitting}
              startError={startError}
              preview={preview}
            />
          </div>
        )}
      </main>
    </div>
  );
}
