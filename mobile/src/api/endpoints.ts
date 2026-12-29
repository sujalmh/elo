import {
  API,
  type ActivityListResponse,
  type ActivityMutationResponse,
  type ActivityRespondRequest,
  type AddSkillRequest,
  type AddSkillResponse,
  type BootstrapResponse,
  type BookSearchResponse,
  type CheckinPhotoResponse,
  type CheckinRequest,
  type CheckinResponse,
  type CheckinContextResponse,
  type ContactSettingsResponse,
  type CreateActivityRequest,
  type CreateCrewRequest,
  type CreateCrewResponse,
  type CreateReadingEntryRequest,
  type CrewOverviewResponse,
  type DeleteAccountResponse,
  type GlobalLeaderboardResponse,
  type JoinCrewRequest,
  type JoinCrewResponse,
  type LeaveCrewResponse,
  type LogReadingSessionRequest,
  type MobileAuthResponse,
  type MobileLoginRequest,
  type MobileSignupRequest,
  type OnboardingCompleteRequest,
  type OnboardingCompleteResponse,
  type OllieBriefResponse,
  type OllieChatRequest,
  type OllieChatResponse,
  type OllieSpeakResponse,
  type VoiceTranscribeResponse,
  type ReadingEntryResponse,
  type ReadingOverviewResponse,
  type ReadingPrivacyRequest,
  type ReadingPrivacyResponse,
  type ReadingSessionResponse,
  type RecallQuestionsResponse,
  type ReceiptResponse,
  type RenameCrewResponse,
  type RotateInviteResponse,
  type ShareCardRequest,
  type ShareCardResponse,
  type SkillOverviewResponse,
  type UpdateContactRequest,
  type UpdatePlanRequest,
  type UpdatePlanResponse,
  type UpdateProfileRequest,
  type UpdateProfileResponse,
  type UpdateReadingEntryRequest,
  type UpdateSkillFocusRequest,
  type UpdateSkillFocusResponse,
} from './contracts';
import {
  apiPublicRequest,
  apiRequest,
  apiTextRequest,
  filePart,
  type RequestOptions,
  type TextResponse,
} from './client';
import { makeIdempotencyKey } from '@/lib/format';

// (unused placeholder type guard removed below)

/* ------------------------------------------------------------------ */
/* Auth                                                                 */
/* ------------------------------------------------------------------ */

export function loginMobile(email: string, password: string): Promise<MobileAuthResponse> {
  const body: MobileLoginRequest = { email: email.trim(), password, client: 'mobile' };
  return apiPublicRequest<MobileAuthResponse>(API.auth.login, { method: 'POST', body });
}

export function signupMobile(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<MobileAuthResponse> {
  const body: MobileSignupRequest = {
    email: input.email.trim(),
    password: input.password,
    displayName: input.displayName.trim(),
    consent: true,
    age18: true,
    client: 'mobile',
  };
  return apiPublicRequest<MobileAuthResponse>(API.auth.signup, { method: 'POST', body });
}

/* ------------------------------------------------------------------ */
/* Bootstrap / profile / onboarding                                     */
/* ------------------------------------------------------------------ */

export function fetchBootstrap(): Promise<BootstrapResponse> {
  return apiRequest<BootstrapResponse>(API.bootstrap);
}

export function createCrew(name: string): Promise<CreateCrewResponse> {
  const body: CreateCrewRequest = { name: name.trim() };
  return apiRequest<CreateCrewResponse>(API.crews.create, { method: 'POST', body });
}

export function joinCrew(code: string): Promise<JoinCrewResponse> {
  const body: JoinCrewRequest = { code: code.trim().toUpperCase() };
  return apiRequest<JoinCrewResponse>(API.crews.join, { method: 'POST', body });
}

/** Admin only: rename the active Crew (PATCH /api/crews). */
export function renameCrew(name: string): Promise<RenameCrewResponse> {
  return apiRequest<RenameCrewResponse>(API.crews.create, { method: 'PATCH', body: { name: name.trim() } });
}

/** Admin only: rotate the active Crew's invite code (POST /api/crews/invite { rotate: true }). */
export function rotateCrewInvite(): Promise<RotateInviteResponse> {
  return apiRequest<RotateInviteResponse>(API.crews.invite, { method: 'POST', body: { rotate: true } });
}

/** Leave the active Crew (own data stays; server promotes an admin / clears the last member). */
export function leaveCrew(): Promise<LeaveCrewResponse> {
  return apiRequest<LeaveCrewResponse>(API.crews.me, { method: 'DELETE' });
}

/** Download the recurring practice reminder `.ics` for the active skill plan (404 when no plan). */
export function getRemindersIcs(): Promise<TextResponse> {
  return apiTextRequest(API.remindersIcs, { headers: { Accept: 'text/calendar, */*' } });
}

export function completeOnboarding(body: OnboardingCompleteRequest): Promise<OnboardingCompleteResponse> {
  return apiRequest<OnboardingCompleteResponse>(API.onboarding.complete, { method: 'POST', body });
}

export function updateProfile(body: UpdateProfileRequest): Promise<UpdateProfileResponse> {
  return apiRequest<UpdateProfileResponse>(API.profile, { method: 'PATCH', body });
}

export function updatePlan(body: UpdatePlanRequest): Promise<UpdatePlanResponse> {
  return apiRequest<UpdatePlanResponse>(API.plan, { method: 'PATCH', body });
}

export function updateSkillFocus(body: UpdateSkillFocusRequest): Promise<UpdateSkillFocusResponse> {
  return apiRequest<UpdateSkillFocusResponse>(API.skillFocus, { method: 'PATCH', body });
}

export function addSkill(body: AddSkillRequest): Promise<AddSkillResponse> {
  return apiRequest<AddSkillResponse>(API.skills, { method: 'POST', body });
}

export function selectSkill(skillId: string): Promise<{ ok: true; skillId: string }> {
  return apiRequest<{ ok: true; skillId: string }>(API.skillSelect, { method: 'POST', body: { skillId } });
}

export function getSkillOverview(skillId: string): Promise<SkillOverviewResponse> {
  return apiRequest<SkillOverviewResponse>(`${API.skillOverview}?skillId=${encodeURIComponent(skillId)}`);
}

export function getLeaderboard(skillName: string): Promise<GlobalLeaderboardResponse> {
  return apiRequest<GlobalLeaderboardResponse>(
    `${API.leaderboard}?skill=${encodeURIComponent(skillName)}&limit=50`,
  );
}

/* ------------------------------------------------------------------ */
/* Check-ins + practice log                                             */
/* ------------------------------------------------------------------ */

export function createCheckin(body: CheckinRequest): Promise<CheckinResponse> {
  return apiRequest<CheckinResponse>(API.checkins, { method: 'POST', body });
}

export interface PickedPhoto {
  uri: string;
  mimeType?: string | null;
  fileName?: string | null;
}

export function uploadCheckinPhoto(checkinId: string, photo: PickedPhoto): Promise<CheckinPhotoResponse> {
  const baseMime = (photo.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase();
  const mime = baseMime === 'image/png' || baseMime === 'image/webp' ? baseMime : 'image/jpeg';
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const name = photo.fileName?.trim() || `practice-photo.${ext}`;
  const form = new FormData();
  form.append('photo', filePart(photo.uri, name, mime));
  return apiRequest<CheckinPhotoResponse>(API.checkinPhoto(checkinId), {
    method: 'POST',
    form,
    timeoutMs: 90_000,
  });
}

export function getCheckinContext(checkinId: string): Promise<CheckinContextResponse> {
  return apiRequest<CheckinContextResponse>(API.checkin(checkinId));
}

/* ------------------------------------------------------------------ */
/* Proofs                                                               */
/* ------------------------------------------------------------------ */

export interface RecordedAudio {
  uri: string;
  durationMs: number;
  /** Defaults to audio/mp4 (expo-audio HIGH_QUALITY records .m4a/AAC in an MP4 container). */
  mimeType?: string;
}

function audioPart(audio: RecordedAudio): Blob {
  const mime = (audio.mimeType || 'audio/mp4').split(';')[0].trim().toLowerCase();
  const name = mime.includes('webm') ? 'take.webm' : 'take.m4a';
  return filePart(audio.uri, name, mime);
}

export type ProofSubmitInput = (
  | { checkinId: string; audio: RecordedAudio; typedText?: undefined; durationMs?: number }
  | { checkinId: string; typedText: string; audio?: undefined; durationMs?: undefined }
) & {
  discardProofId?: string;
  /** Cold Recall ("From Memory") prompt id from POST /api/proofs/recall-questions. */
  recallPromptId?: string;
};

export function getRecallQuestions(checkinId: string): Promise<RecallQuestionsResponse> {
  return apiRequest<RecallQuestionsResponse>(API.proofs.recallQuestions, {
    method: 'POST',
    body: { checkinId },
    timeoutMs: 45_000,
  });
}

export function submitProof(input: ProofSubmitInput): Promise<import('./contracts').ProofSubmitResponse> {
  const form = new FormData();
  form.append('proofCheckinId', input.checkinId);
  if (input.discardProofId) form.append('discardProofId', input.discardProofId);
  if (input.recallPromptId) form.append('recallPromptId', input.recallPromptId);
  if (input.audio) {
    form.append('durationMs', String(Math.max(0, Math.round(input.audio.durationMs))));
    form.append('audio', audioPart(input.audio));
  } else if (input.typedText) {
    form.append('typedText', input.typedText.trim());
  }
  return apiRequest<import('./contracts').ProofSubmitResponse>(API.proofs.submit, {
    method: 'POST',
    form,
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
    timeoutMs: 120_000,
  });
}

export function getProofQuestion(proofId: string): Promise<import('./contracts').ProofQuestionResponse> {
  return apiRequest<import('./contracts').ProofQuestionResponse>(API.proofs.question(proofId));
}

export type ProofAnswerInput =
  | { kind: 'audio'; audio: RecordedAudio }
  | { kind: 'typed'; typedText: string }
  | { kind: 'skip' };

export function answerProof(
  proofId: string,
  input: ProofAnswerInput,
): Promise<{ receipt: ReceiptResponse }> {
  const headers = { 'Idempotency-Key': makeIdempotencyKey() };
  if (input.kind === 'audio') {
    const form = new FormData();
    form.append('audio', audioPart(input.audio));
    form.append('durationMs', String(Math.max(0, Math.round(input.audio.durationMs))));
    return apiRequest<{ receipt: ReceiptResponse }>(API.proofs.answer(proofId), {
      method: 'POST',
      form,
      headers,
      timeoutMs: 120_000,
    });
  }
  if (input.kind === 'typed') {
    return apiRequest<{ receipt: ReceiptResponse }>(API.proofs.answer(proofId), {
      method: 'POST',
      body: { typedText: input.typedText.trim() },
      headers,
      timeoutMs: 120_000,
    });
  }
  return apiRequest<{ receipt: ReceiptResponse }>(API.proofs.answer(proofId), {
    method: 'POST',
    body: { skipped: true },
    headers,
    timeoutMs: 120_000,
  });
}

export function getReceipt(proofId: string): Promise<ReceiptResponse> {
  return apiRequest<ReceiptResponse>(API.proofs.receipt(proofId));
}

export function createShareCard(proofId: string, body: ShareCardRequest): Promise<ShareCardResponse> {
  return apiRequest<ShareCardResponse>(API.proofs.shareCard(proofId), { method: 'POST', body });
}

export function retryProof(proofId: string): Promise<unknown> {
  return apiRequest<unknown>(API.proofs.retry(proofId), { method: 'POST', body: {} });
}

export function speakOllie(text: string, languageCode?: string): Promise<OllieSpeakResponse> {
  return apiRequest<OllieSpeakResponse>(API.ollie.speak, {
    method: 'POST',
    body: languageCode ? { text, languageCode } : { text },
    timeoutMs: 40_000,
  });
}

/** POST /api/ollie/chat - one Ollie turn (onboarding / coach / progress). Text always works; audio may be null. */
export function ollieChat(body: OllieChatRequest): Promise<OllieChatResponse> {
  return apiRequest<OllieChatResponse>(API.ollie.chat, {
    method: 'POST',
    body,
    timeoutMs: 50_000,
  });
}

/** GET /api/ollie/brief - Ollie's daily spoken line for Today (falls back client-side when unavailable). */
export function getOllieBrief(): Promise<OllieBriefResponse> {
  return apiRequest<OllieBriefResponse>(API.ollie.brief, { timeoutMs: 25_000 });
}

/** POST /api/voice/transcribe - Saaras STT for a short Ollie voice message (multipart `audio` + `durationMs`). */
export function transcribeVoice(audio: RecordedAudio): Promise<VoiceTranscribeResponse> {
  const form = new FormData();
  form.append('audio', audioPart(audio));
  form.append('durationMs', String(Math.max(0, Math.round(audio.durationMs))));
  return apiRequest<VoiceTranscribeResponse>(API.voice.transcribe, {
    method: 'POST',
    form,
    timeoutMs: 45_000,
  });
}

/* ------------------------------------------------------------------ */
/* Crew + activities                                                    */
/* ------------------------------------------------------------------ */

export function getCrewOverview(): Promise<CrewOverviewResponse> {
  return apiRequest<CrewOverviewResponse>(API.crewOverview);
}

export function cheerProof(proofId: string): Promise<{ ok: true; proofId: string; cheerCount: number; cheeredByMe: boolean }> {
  return apiRequest(API.proofs.receipt(proofId).replace('/receipt', '/cheer'), { method: 'POST', body: {} });
}

export function witnessProof(
  proofId: string,
  action: { action: 'vouch' } | { action: 'flag'; reason: 'fake' | 'irrelevant' | 'unsafe' | 'other' },
): Promise<unknown> {
  return apiRequest(API.proofs.receipt(proofId).replace('/receipt', '/witness'), { method: 'POST', body: action });
}

export function listActivities(params: { from?: string; to?: string } = {}): Promise<ActivityListResponse> {
  const query = new URLSearchParams();
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  const suffix = query.toString();
  return apiRequest<ActivityListResponse>(suffix ? `${API.activities}?${suffix}` : API.activities);
}

export function createActivity(body: CreateActivityRequest): Promise<ActivityMutationResponse> {
  return apiRequest<ActivityMutationResponse>(API.activities, { method: 'POST', body });
}

export function respondActivity(id: string, body: ActivityRespondRequest): Promise<ActivityMutationResponse> {
  return apiRequest<ActivityMutationResponse>(`${API.activity(id)}/respond`, { method: 'POST', body });
}

export function updateActivity(
  id: string,
  body: import('./contracts').UpdateActivityRequest,
): Promise<ActivityMutationResponse> {
  return apiRequest<ActivityMutationResponse>(API.activity(id), { method: 'PATCH', body });
}

export function getContact(): Promise<ContactSettingsResponse> {
  return apiRequest<ContactSettingsResponse>(API.contact);
}

export function updateContact(body: UpdateContactRequest): Promise<ContactSettingsResponse> {
  return apiRequest<ContactSettingsResponse>(API.contact, { method: 'PATCH', body });
}

/* ------------------------------------------------------------------ */
/* Reading                                                              */
/* ------------------------------------------------------------------ */

export function getReadingOverview(skillId: string): Promise<ReadingOverviewResponse> {
  return apiRequest<ReadingOverviewResponse>(`${API.readingOverview}?skillId=${encodeURIComponent(skillId)}`);
}

export function searchBooks(query: string): Promise<BookSearchResponse> {
  return apiRequest<BookSearchResponse>(`${API.booksSearch}?q=${encodeURIComponent(query.trim())}`);
}

export function createReadingEntry(body: CreateReadingEntryRequest): Promise<ReadingEntryResponse> {
  return apiRequest<ReadingEntryResponse>(API.readingEntries, { method: 'POST', body });
}

export function updateReadingEntry(
  id: string,
  body: UpdateReadingEntryRequest,
): Promise<ReadingEntryResponse> {
  return apiRequest<ReadingEntryResponse>(API.readingEntry(id), { method: 'PATCH', body });
}

export function logReadingSession(
  entryId: string,
  body: LogReadingSessionRequest,
): Promise<ReadingSessionResponse> {
  return apiRequest<ReadingSessionResponse>(API.readingSessions(entryId), { method: 'POST', body });
}

export function updateReadingPrivacy(body: ReadingPrivacyRequest): Promise<ReadingPrivacyResponse> {
  return apiRequest<ReadingPrivacyResponse>(API.readingPrivacy, { method: 'PATCH', body });
}

/* ------------------------------------------------------------------ */
/* Account                                                              */
/* ------------------------------------------------------------------ */

export function deleteAccount(): Promise<DeleteAccountResponse> {
  return apiRequest<DeleteAccountResponse>(API.accountDelete, { method: 'POST', body: { confirmation: 'DELETE' } });
}

// re-export helper for screens that want the shared option shape
export type { RequestOptions };
