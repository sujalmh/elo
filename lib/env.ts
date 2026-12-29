// Server-only configuration. Never import from client components.
//
// Nothing here runs or throws at module load: `getEnv()` reads and validates `process.env`
// lazily on first call and caches the result, so `next build` succeeds without secrets.
// Missing secrets are reported only when a feature that needs them is actually used, via
// `require*` helpers, and error messages list variable NAMES only — never values.

import { z } from 'zod';
import { AppError } from '@/lib/domain/errors';

export type EnvVarName =
  | 'NEXT_PUBLIC_APP_URL'
  | 'NEXT_PUBLIC_SUPABASE_URL'
  | 'NEXT_PUBLIC_SUPABASE_ANON_KEY'
  | 'SUPABASE_SERVICE_ROLE_KEY'
  | 'SARVAM_API_KEY'
  | 'SARVAM_STT_MODEL'
  | 'SARVAM_STRUCTURED_MODEL'
  | 'SARVAM_CHAT_MODEL'
  | 'SARVAM_FALLBACK_MODEL'
  | 'SARVAM_PRISM_MODEL'
  | 'SARVAM_TTS_MODEL'
  | 'SARVAM_TTS_SPEAKERS_JSON'
  | 'APP_SECRET'
  | 'CRON_SECRET'
  | 'AI_DISABLED'
  | 'DAILY_AI_BUDGET_INR'
  | 'AI_USER_DAILY_BUDGET_INR'
  | 'AI_USER_DAILY_REQUEST_LIMIT'
  | 'PRISM_VERIFY_THRESHOLD'
  | 'DEMO_SEED_ENABLED'
  | 'NEXT_PUBLIC_FIREBASE_API_KEY'
  | 'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN'
  | 'NEXT_PUBLIC_FIREBASE_PROJECT_ID'
  | 'NEXT_PUBLIC_FIREBASE_APP_ID'
  | 'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID'
  | 'FIREBASE_PROJECT_ID'
  | 'SARVAM_VOICE_API_KEY'
  | 'SARVAM_VOICE_ORG_ID'
  | 'SARVAM_VOICE_WORKSPACE_ID'
  | 'SARVAM_VOICE_APP_ID'
  | 'SARVAM_VOICE_APP_VERSION'
  | 'SARVAM_VOICE_CONNECTION_ID'
  | 'SARVAM_VOICE_FROM_NUMBER'
  | 'SARVAM_VOICE_CALLS_ENABLED'
  | 'SARVAM_VOICE_INR_PER_MINUTE'
  | 'CALL_WEBHOOK_TOKEN';

export interface Env {
  /** Public origin of the app, no trailing slash. Defaults to http://localhost:3000. */
  appUrl: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  supabaseServiceRoleKey?: string;
  sarvamApiKey?: string;
  sarvamSttModel: string;
  /** Optional DeepSeek-only structured chat override. */
  sarvamStructuredModel?: string;
  sarvamChatModel: string;
  sarvamFallbackModel: string;
  sarvamPrismModel: string;
  sarvamTtsModel: string;
  /** Raw JSON map of Ollie voice overrides per language, e.g. {"en-IN":"nupur_en_kids"}. */
  sarvamTtsSpeakersJson?: string;
  appSecret?: string;
  cronSecret?: string;
  aiDisabled: boolean;
  dailyAiBudgetInr: number;
  /** Per-user Proof-Day AI budget (INR) and logical AI request cap. */
  aiUserDailyBudgetInr: number;
  aiUserDailyRequestLimit: number;
  prismVerifyThreshold: number;
  demoSeedEnabled: boolean;
  /** Public Firebase web config (the UI reads these directly; the server only needs the project id). */
  firebaseApiKey?: string;
  firebaseAuthDomain?: string;
  firebaseProjectId?: string;
  firebaseAppId?: string;
  firebaseMessagingSenderId?: string;
  /** Sarvam Voice Agents Instant Outbound (Elo Reminder) configuration. */
  sarvamVoiceApiKey?: string;
  sarvamVoiceOrgId?: string;
  sarvamVoiceWorkspaceId?: string;
  sarvamVoiceAppId?: string;
  sarvamVoiceAppVersion?: number;
  sarvamVoiceConnectionId?: string;
  sarvamVoiceFromNumber?: string;
  /** Safety switch: outbound calls only dial when SARVAM_VOICE_CALLS_ENABLED === '1'. */
  sarvamVoiceCallsEnabled: boolean;
  /** Optional outbound voice accounting rate (INR per call minute); default 0 when unknown. */
  sarvamVoiceInrPerMinute: number;
  callWebhookToken?: string;
  nodeEnv: string;
  isProduction: boolean;
}

/** Non-throwing presence flags for health checks and diagnostics. Reads `process.env` raw. */
export interface EnvPresence {
  supabase: boolean;
  supabaseAdmin: boolean;
  sarvam: boolean;
  appSecret: boolean;
  cronSecret: boolean;
  /** True when the Firebase project id needed to verify Google ID tokens is set. */
  firebase: boolean;
}

/** Thrown when a feature needs env vars that are missing. Lists variable names only. */
export class EnvNotConfiguredError extends AppError {
  readonly missing: readonly string[];

  constructor(missing: readonly string[]) {
    const names = missing.join(', ');
    super('not_configured', `Elo isn't fully set up on the server yet. Missing: ${names}.`, {
      status: 503,
      retryable: false,
    });
    this.name = 'EnvNotConfiguredError';
    this.missing = [...missing];
  }
}

function text(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

const flagSchema = z
  .string()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(['0', '1', 'true', 'false']))
  .transform((v) => v === '1' || v === 'true');

const urlSchema = z.string().url();

const rawSchema = z.object({
  nextPublicAppUrl: urlSchema,
  nextPublicSupabaseUrl: urlSchema.optional(),
  nextPublicSupabaseAnonKey: z.string().min(1).optional(),
  supabaseServiceRoleKey: z.string().min(1).optional(),
  sarvamApiKey: z.string().min(1).optional(),
  sarvamSttModel: z.string().min(1),
  sarvamStructuredModel: z.string().min(1).optional(),
  sarvamChatModel: z.string().min(1),
  sarvamFallbackModel: z.string().min(1),
  sarvamPrismModel: z.string().min(1),
  sarvamTtsModel: z.string().min(1),
  sarvamTtsSpeakersJson: z.string().optional(),
  appSecret: z.string().optional(),
  cronSecret: z.string().optional(),
  aiDisabled: flagSchema,
  dailyAiBudgetInr: z.coerce.number().min(0),
  aiUserDailyBudgetInr: z.coerce.number().min(0),
  aiUserDailyRequestLimit: z.coerce.number().int().min(0),
  sarvamVoiceInrPerMinute: z.coerce.number().min(0),
  prismVerifyThreshold: z.coerce.number().min(0).max(1),
  demoSeedEnabled: flagSchema,
  nextPublicFirebaseApiKey: z.string().min(1).optional(),
  nextPublicFirebaseAuthDomain: z.string().min(1).optional(),
  firebaseProjectId: z.string().min(1).optional(),
  nextPublicFirebaseAppId: z.string().min(1).optional(),
  nextPublicFirebaseMessagingSenderId: z.string().min(1).optional(),
});

const FIELD_TO_VAR: Record<keyof z.infer<typeof rawSchema>, EnvVarName> = {
  nextPublicAppUrl: 'NEXT_PUBLIC_APP_URL',
  nextPublicSupabaseUrl: 'NEXT_PUBLIC_SUPABASE_URL',
  nextPublicSupabaseAnonKey: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  supabaseServiceRoleKey: 'SUPABASE_SERVICE_ROLE_KEY',
  sarvamApiKey: 'SARVAM_API_KEY',
  sarvamSttModel: 'SARVAM_STT_MODEL',
  sarvamStructuredModel: 'SARVAM_STRUCTURED_MODEL',
  sarvamChatModel: 'SARVAM_CHAT_MODEL',
  sarvamFallbackModel: 'SARVAM_FALLBACK_MODEL',
  sarvamPrismModel: 'SARVAM_PRISM_MODEL',
  sarvamTtsModel: 'SARVAM_TTS_MODEL',
  sarvamTtsSpeakersJson: 'SARVAM_TTS_SPEAKERS_JSON',
  appSecret: 'APP_SECRET',
  cronSecret: 'CRON_SECRET',
  aiDisabled: 'AI_DISABLED',
  dailyAiBudgetInr: 'DAILY_AI_BUDGET_INR',
  aiUserDailyBudgetInr: 'AI_USER_DAILY_BUDGET_INR',
  aiUserDailyRequestLimit: 'AI_USER_DAILY_REQUEST_LIMIT',
  sarvamVoiceInrPerMinute: 'SARVAM_VOICE_INR_PER_MINUTE',
  prismVerifyThreshold: 'PRISM_VERIFY_THRESHOLD',
  demoSeedEnabled: 'DEMO_SEED_ENABLED',
  nextPublicFirebaseApiKey: 'NEXT_PUBLIC_FIREBASE_API_KEY',
  nextPublicFirebaseAuthDomain: 'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN',
  firebaseProjectId: 'NEXT_PUBLIC_FIREBASE_PROJECT_ID',
  nextPublicFirebaseAppId: 'NEXT_PUBLIC_FIREBASE_APP_ID',
  nextPublicFirebaseMessagingSenderId: 'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
};

function parseEnv(source: NodeJS.ProcessEnv): Env {
  const raw = {
    nextPublicAppUrl: text(source.NEXT_PUBLIC_APP_URL) ?? 'http://localhost:3000',
    nextPublicSupabaseUrl: text(source.NEXT_PUBLIC_SUPABASE_URL),
    nextPublicSupabaseAnonKey: text(source.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    supabaseServiceRoleKey: text(source.SUPABASE_SERVICE_ROLE_KEY),
    sarvamApiKey: text(source.SARVAM_API_KEY),
    sarvamSttModel: text(source.SARVAM_STT_MODEL) ?? 'saaras:v4',
    sarvamStructuredModel: text(source.SARVAM_STRUCTURED_MODEL),
    sarvamChatModel: text(source.SARVAM_CHAT_MODEL) ?? 'deepseekv4.1-flash-1214',
    sarvamFallbackModel: text(source.SARVAM_FALLBACK_MODEL) ?? 'deepseekv4.1-flash-1214',
    sarvamPrismModel: text(source.SARVAM_PRISM_MODEL) ?? 'sarvam-prism',
    sarvamTtsModel: text(source.SARVAM_TTS_MODEL) ?? 'bulbul:v4-flash',
    sarvamTtsSpeakersJson: text(source.SARVAM_TTS_SPEAKERS_JSON),
    appSecret: text(source.APP_SECRET),
    cronSecret: text(source.CRON_SECRET),
    aiDisabled: text(source.AI_DISABLED) ?? '0',
    dailyAiBudgetInr: text(source.DAILY_AI_BUDGET_INR) ?? '150',
    aiUserDailyBudgetInr: text(source.AI_USER_DAILY_BUDGET_INR) ?? '25',
    aiUserDailyRequestLimit: text(source.AI_USER_DAILY_REQUEST_LIMIT) ?? '120',
    sarvamVoiceInrPerMinute: text(source.SARVAM_VOICE_INR_PER_MINUTE) ?? '0',
    prismVerifyThreshold: text(source.PRISM_VERIFY_THRESHOLD) ?? '0.70',
    demoSeedEnabled: text(source.DEMO_SEED_ENABLED) ?? '0',
    nextPublicFirebaseApiKey: text(source.NEXT_PUBLIC_FIREBASE_API_KEY),
    nextPublicFirebaseAuthDomain: text(source.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
    firebaseProjectId: text(source.NEXT_PUBLIC_FIREBASE_PROJECT_ID) ?? text(source.FIREBASE_PROJECT_ID),
    nextPublicFirebaseAppId: text(source.NEXT_PUBLIC_FIREBASE_APP_ID),
    nextPublicFirebaseMessagingSenderId: text(source.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID),
  };

  const parsed = rawSchema.safeParse(raw);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => FIELD_TO_VAR[issue.path[0] as keyof typeof FIELD_TO_VAR]).filter(Boolean))];
    throw new AppError('not_configured', `Elo's server environment has invalid values for: ${names.join(', ') || 'unknown'}.`);
  }

  const v = parsed.data;
  const nodeEnv = text(source.NODE_ENV) ?? 'development';
  return {
    appUrl: v.nextPublicAppUrl.replace(/\/+$/, ''),
    supabaseUrl: v.nextPublicSupabaseUrl,
    supabaseAnonKey: v.nextPublicSupabaseAnonKey,
    supabaseServiceRoleKey: v.supabaseServiceRoleKey,
    sarvamApiKey: v.sarvamApiKey,
    sarvamSttModel: v.sarvamSttModel,
    sarvamStructuredModel: v.sarvamStructuredModel,
    sarvamChatModel: v.sarvamChatModel,
    sarvamFallbackModel: v.sarvamFallbackModel,
    sarvamPrismModel: v.sarvamPrismModel,
    sarvamTtsModel: v.sarvamTtsModel,
    sarvamTtsSpeakersJson: v.sarvamTtsSpeakersJson,
    appSecret: v.appSecret,
    cronSecret: v.cronSecret,
    aiDisabled: v.aiDisabled,
    dailyAiBudgetInr: v.dailyAiBudgetInr,
    aiUserDailyBudgetInr: v.aiUserDailyBudgetInr,
    aiUserDailyRequestLimit: v.aiUserDailyRequestLimit,
    sarvamVoiceInrPerMinute: v.sarvamVoiceInrPerMinute,
    prismVerifyThreshold: v.prismVerifyThreshold,
    demoSeedEnabled: v.demoSeedEnabled,
    firebaseApiKey: v.nextPublicFirebaseApiKey,
    firebaseAuthDomain: v.nextPublicFirebaseAuthDomain,
    firebaseProjectId: v.firebaseProjectId,
    firebaseAppId: v.nextPublicFirebaseAppId,
    firebaseMessagingSenderId: v.nextPublicFirebaseMessagingSenderId,
    sarvamVoiceApiKey: text(source.SARVAM_VOICE_API_KEY),
    sarvamVoiceOrgId: text(source.SARVAM_VOICE_ORG_ID),
    sarvamVoiceWorkspaceId: text(source.SARVAM_VOICE_WORKSPACE_ID),
    sarvamVoiceAppId: text(source.SARVAM_VOICE_APP_ID),
    sarvamVoiceAppVersion: (() => {
      const rawVersion = text(source.SARVAM_VOICE_APP_VERSION);
      if (!rawVersion || !/^\d+$/.test(rawVersion)) return undefined;
      const parsedVersion = Number(rawVersion);
      return parsedVersion >= 1 ? parsedVersion : undefined;
    })(),
    sarvamVoiceConnectionId: text(source.SARVAM_VOICE_CONNECTION_ID),
    sarvamVoiceFromNumber: text(source.SARVAM_VOICE_FROM_NUMBER),
    sarvamVoiceCallsEnabled: text(source.SARVAM_VOICE_CALLS_ENABLED) === '1',
    callWebhookToken: text(source.CALL_WEBHOOK_TOKEN),
    nodeEnv,
    isProduction: nodeEnv === 'production',
  };
}

let cachedEnv: Env | null = null;

/** Lazily read, validate and cache env. Never requires secrets to be present. */
export function getEnv(): Env {
  if (!cachedEnv) cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

/** Test seam: clear the cache after mutating `process.env`. */
export function resetEnvCache(): void {
  cachedEnv = null;
}

/** Non-throwing presence check (raw process.env); safe for `/api/health` with no config. */
export function getEnvPresence(): EnvPresence {
  const has = (name: EnvVarName) => text(process.env[name]) !== undefined;
  return {
    supabase: has('NEXT_PUBLIC_SUPABASE_URL') && has('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    supabaseAdmin: has('NEXT_PUBLIC_SUPABASE_URL') && has('SUPABASE_SERVICE_ROLE_KEY'),
    sarvam: has('SARVAM_API_KEY'),
    appSecret: has('APP_SECRET'),
    cronSecret: has('CRON_SECRET'),
    firebase: has('NEXT_PUBLIC_FIREBASE_PROJECT_ID') || has('FIREBASE_PROJECT_ID'),
  };
}

function requireValues(pairs: Array<[EnvVarName, string | undefined]>): void {
  const missing = pairs.filter(([, value]) => !value).map(([name]) => name);
  if (missing.length > 0) throw new EnvNotConfiguredError(missing);
}

/** Supabase URL + anon key for the cookie-scoped auth client. */
export function requireSupabaseAuthEnv(): { url: string; anonKey: string } {
  const env = getEnv();
  requireValues([
    ['NEXT_PUBLIC_SUPABASE_URL', env.supabaseUrl],
    ['NEXT_PUBLIC_SUPABASE_ANON_KEY', env.supabaseAnonKey],
  ]);
  return { url: env.supabaseUrl as string, anonKey: env.supabaseAnonKey as string };
}

/** Supabase URL + service role key for the server-only admin client. */
export function requireSupabaseAdminEnv(): { url: string; serviceRoleKey: string } {
  const env = getEnv();
  requireValues([
    ['NEXT_PUBLIC_SUPABASE_URL', env.supabaseUrl],
    ['SUPABASE_SERVICE_ROLE_KEY', env.supabaseServiceRoleKey],
  ]);
  return { url: env.supabaseUrl as string, serviceRoleKey: env.supabaseServiceRoleKey as string };
}

export interface SarvamEnv {
  apiKey: string;
  sttModel: string;
  structuredModel?: string;
  chatModel: string;
  fallbackModel: string;
  prismModel: string;
  ttsModel: string;
  ttsSpeakersJson?: string;
  aiDisabled: boolean;
  dailyAiBudgetInr: number;
  aiUserDailyBudgetInr: number;
  aiUserDailyRequestLimit: number;
  prismVerifyThreshold: number;
}

/** Sarvam key + model IDs. Model IDs always have defaults; only the API key is required. */
export function requireSarvamEnv(): SarvamEnv {
  const env = getEnv();
  requireValues([['SARVAM_API_KEY', env.sarvamApiKey]]);
  return {
    apiKey: env.sarvamApiKey as string,
    sttModel: env.sarvamSttModel,
    structuredModel: env.sarvamStructuredModel,
    chatModel: env.sarvamChatModel,
    fallbackModel: env.sarvamFallbackModel,
    prismModel: env.sarvamPrismModel,
    ttsModel: env.sarvamTtsModel,
    ttsSpeakersJson: env.sarvamTtsSpeakersJson,
    aiDisabled: env.aiDisabled,
    dailyAiBudgetInr: env.dailyAiBudgetInr,
    aiUserDailyBudgetInr: env.aiUserDailyBudgetInr,
    aiUserDailyRequestLimit: env.aiUserDailyRequestLimit,
    prismVerifyThreshold: env.prismVerifyThreshold,
  };
}

/** Bearer secret for the retention cron route. */
export function requireCronSecret(): string {
  const env = getEnv();
  requireValues([['CRON_SECRET', env.cronSecret]]);
  return env.cronSecret as string;
}

/** Server-side HMAC/derivation secret. */
export function requireAppSecret(): string {
  const env = getEnv();
  requireValues([['APP_SECRET', env.appSecret]]);
  return env.appSecret as string;
}


/* ------------------------------------------------------------------ */
/* Sarvam Voice Agents — activity call reminders                        */
/* ------------------------------------------------------------------ */

export interface VoiceCallEnv {
  apiKey: string;
  orgId: string;
  workspaceId: string;
  appId: string;
  appVersion: number;
  connectionId: string;
  fromNumber: string;
  webhookToken: string;
  /** Only true when SARVAM_VOICE_CALLS_ENABLED === '1' (safety switch; default off). */
  callsEnabled: boolean;
}

/** Optional read (never throws): scheduler uses this to skip safely when calls are off. */
export function getVoiceCallEnv(): Partial<VoiceCallEnv> & { callsEnabled: boolean } {
  const env = getEnv();
  return {
    apiKey: env.sarvamVoiceApiKey,
    orgId: env.sarvamVoiceOrgId,
    workspaceId: env.sarvamVoiceWorkspaceId,
    appId: env.sarvamVoiceAppId,
    appVersion: env.sarvamVoiceAppVersion,
    connectionId: env.sarvamVoiceConnectionId,
    fromNumber: env.sarvamVoiceFromNumber,
    webhookToken: env.callWebhookToken,
    callsEnabled: env.sarvamVoiceCallsEnabled,
  };
}

/** True only when SARVAM_VOICE_CALLS_ENABLED is exactly '1'. */
export function voiceCallsEnabled(): boolean {
  return text(process.env.SARVAM_VOICE_CALLS_ENABLED) === '1';
}

/** All Voice Agents dialing values; missing names listed only (never values). */
export function requireVoiceCallEnv(): VoiceCallEnv {
  const env = getEnv();
  requireValues([
    ['SARVAM_VOICE_API_KEY', env.sarvamVoiceApiKey],
    ['SARVAM_VOICE_ORG_ID', env.sarvamVoiceOrgId],
    ['SARVAM_VOICE_WORKSPACE_ID', env.sarvamVoiceWorkspaceId],
    ['SARVAM_VOICE_APP_ID', env.sarvamVoiceAppId],
    ['SARVAM_VOICE_APP_VERSION', env.sarvamVoiceAppVersion ? String(env.sarvamVoiceAppVersion) : undefined],
    ['SARVAM_VOICE_CONNECTION_ID', env.sarvamVoiceConnectionId],
    ['SARVAM_VOICE_FROM_NUMBER', env.sarvamVoiceFromNumber],
    ['CALL_WEBHOOK_TOKEN', env.callWebhookToken],
  ]);
  return {
    apiKey: env.sarvamVoiceApiKey!,
    orgId: env.sarvamVoiceOrgId!,
    workspaceId: env.sarvamVoiceWorkspaceId!,
    appId: env.sarvamVoiceAppId!,
    appVersion: env.sarvamVoiceAppVersion!,
    connectionId: env.sarvamVoiceConnectionId!,
    fromNumber: env.sarvamVoiceFromNumber!,
    webhookToken: env.callWebhookToken!,
    callsEnabled: voiceCallsEnabled(),
  };
}

/** Webhook token (CALL_WEBHOOK_TOKEN); missing → EnvNotConfiguredError naming only the var. */
export function requireCallWebhookToken(): string {
  const env = getEnv();
  requireValues([['CALL_WEBHOOK_TOKEN', env.callWebhookToken]]);
  return env.callWebhookToken!;
}
