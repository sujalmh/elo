import { describe, expect, it } from 'vitest';
import { buildOutboundCallPayload, outboundEndpoint } from '@/lib/services/activityCallScheduler';
import {
  CALL_CONSENT_VERSION,
  E164_PATTERN,
  isContactCallable,
  mapContactSettings,
  type ContactRow,
} from '@/lib/services/contact';

const env = {
  apiKey: 'test-key',
  orgId: 'org-1',
  workspaceId: 'ws-1',
  appId: 'app-1',
  appVersion: 3,
  connectionId: 'conn-1',
  fromNumber: '+919000000000',
  webhookToken: 'wh token/+=',
  webhookUrlBase: 'https://elo.example.test',
  callsEnabled: true,
};

describe('buildOutboundCallPayload', () => {
  it('builds the Instant Outbound body for an initial skill reminder', () => {
    const payload = buildOutboundCallPayload({
      env,
      job: { id: 'job-1', kind: 'initial' },
      activity: {
        id: 'act-1',
        title: 'Reading',
        kind: 'skill',
        starts_at: '2026-12-26T14:00:00.000Z', // 19:30 IST
      },
      userId: 'user-1',
      phone: '+919876543210',
      userName: 'Riya',
      ollieLang: 'hi-IN',
      motivationLine: 'should be ignored on initial calls',
    }) as {
      app_config: Record<string, any>;
      user_config: Record<string, unknown>;
      webhook_config: { url: string; metadata: Record<string, string> };
    };

    expect(payload.user_config).toEqual({ user_phone_number: '+919876543210' });
    expect(payload.app_config.app_id).toBe('app-1');
    expect(payload.app_config.app_version).toBe(3);
    expect(payload.app_config.app_type).toBe('agent');
    expect(payload.app_config.connection_config).toEqual({
      connection_id: 'conn-1',
      agent_phone_number: '+919000000000',
    });
    expect(payload.app_config.agent_variables).toEqual({
      user_name: 'Riya',
      activity_title: 'Reading',
      activity_kind: 'skill',
      activity_time: '7:30 pm',
      is_callback: false,
      motivation_line: null,
    });
    expect(payload.app_config.app_overrides.initial_language_name).toBe('Hindi');
    expect(payload.app_config.app_overrides.initial_bot_message).toContain('Reading');
    expect(payload.app_config.app_overrides.initial_bot_message).toContain('7:30 pm');
    expect(payload.webhook_config.url).toBe(
      'https://elo.example.test/api/webhooks/sarvam/outbound?token=wh%20token%2F%2B%3D',
    );
    expect(payload.webhook_config.metadata).toEqual({
      callJobId: 'job-1',
      activityId: 'act-1',
      userId: 'user-1',
    });
  });

  it('includes the callback flag, motivation line and Crew wording for snooze callbacks', () => {
    const payload = buildOutboundCallPayload({
      env,
      job: { id: 'job-2', kind: 'snooze' },
      activity: { id: 'act-2', title: 'Crew standup', kind: 'group', starts_at: '2026-12-26T02:30:00.000Z' },
      userId: 'user-2',
      phone: '+919876543211',
      userName: 'Dev',
      ollieLang: null,
      motivationLine: 'Open your book for two minutes.',
    }) as { app_config: Record<string, any> };

    expect(payload.app_config.agent_variables.is_callback).toBe(true);
    expect(payload.app_config.agent_variables.motivation_line).toBe('Open your book for two minutes.');
    expect(payload.app_config.agent_variables.activity_time).toBe('8:00 am');
    expect(payload.app_config.agent_variables.activity_kind).toBe('group');
    expect(payload.app_config.app_overrides.initial_language_name).toBe('English');
    expect(payload.app_config.app_overrides.initial_bot_message).toContain('nudge');
  });

  it('falls back to the deterministic callback line when no motivation is supplied', () => {
    const payload = buildOutboundCallPayload({
      env,
      job: { id: 'job-3', kind: 'snooze' },
      activity: { id: 'act-3', title: 'Python', kind: 'skill', starts_at: '2026-12-26T14:00:00.000Z' },
      userId: 'user-3',
      phone: '+919876543212',
      userName: 'Asha',
      ollieLang: 'en-IN',
      motivationLine: '   ',
    }) as { app_config: Record<string, any> };
    expect(payload.app_config.agent_variables.motivation_line).toContain('Two minutes');
  });

  it('targets the org/workspace instant outbound endpoint', () => {
    expect(outboundEndpoint({ orgId: 'org 1', workspaceId: 'ws/2' })).toBe(
      'https://apps.sarvam.ai/api/outbounds/v1/orgs/org 1/workspaces/ws/2/outbounds',
    );
  });
});

describe('contact callability', () => {
  const base: ContactRow = {
    user_id: 'user-1',
    phone_e164: '+919876543210',
    call_consent_at: '2026-12-26T10:00:00.000Z',
    call_consent_version: CALL_CONSENT_VERSION,
    call_reminders_enabled: true,
  };

  it('requires phone + consent timestamp + global toggle', () => {
    expect(isContactCallable(base)).toBe(true);
    expect(isContactCallable(null)).toBe(false);
    expect(isContactCallable({ ...base, phone_e164: null })).toBe(false);
    expect(isContactCallable({ ...base, call_consent_at: null })).toBe(false);
    expect(isContactCallable({ ...base, call_reminders_enabled: false })).toBe(false);
    expect(isContactCallable({ ...base, phone_e164: '9876543210' })).toBe(false);
  });

  it('maps ContactSettings with a derived callable flag', () => {
    expect(mapContactSettings(base)).toEqual({
      phoneE164: '+919876543210',
      callConsent: true,
      callConsentAt: '2026-12-26T10:00:00.000Z',
      callConsentVersion: CALL_CONSENT_VERSION,
      callRemindersEnabled: true,
      callable: true,
    });
    expect(mapContactSettings(null)).toEqual({
      phoneE164: null,
      callConsent: false,
      callConsentAt: null,
      callConsentVersion: null,
      callRemindersEnabled: false,
      callable: false,
    });
    expect(mapContactSettings({ ...base, call_consent_at: null }).callable).toBe(false);
  });

  it('validates E.164 numbers', () => {
    expect(E164_PATTERN.test('+919876543210')).toBe(true);
    expect(E164_PATTERN.test('+14155550123')).toBe(true);
    expect(E164_PATTERN.test('+0123456789')).toBe(false);
    expect(E164_PATTERN.test('9876543210')).toBe(false);
    expect(E164_PATTERN.test('+91 98765 43210')).toBe(false);
    expect(E164_PATTERN.test('+1234567')).toBe(false);
  });
});
