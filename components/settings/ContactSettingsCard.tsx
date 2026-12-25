'use client';

import { useEffect, useId, useState } from 'react';
import {
  API,
  type ContactSettings,
  type ContactSettingsResponse,
  type UpdateContactRequest,
} from '@/lib/contracts';
import { Button } from '@/components/ui/Button';
import styles from './ContactSettingsCard.module.css';

const PHONE_RE = /^\+[1-9]\d{7,14}$/;

function callableCopy(contact: ContactSettings): string {
  if (contact.callable) {
    return 'Call reminders are on. Elo will call you at activity times you choose.';
  }
  if (!contact.phoneE164) return 'Add a phone number to turn on call reminders.';
  if (!contact.callConsent) return 'Calls need your consent before Elo can ring you.';
  if (!contact.callRemindersEnabled) return 'Call reminders are paused. Everything still shows in the app.';
  return 'Call reminders will start once your number and consent are saved.';
}

/**
 * You → Call reminders: phone (E.164), explicit call consent and the global
 * call-reminders toggle. Hidden quietly until the contact route is live.
 */
export function ContactSettingsCard() {
  const uid = useId();
  const [available, setAvailable] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [contact, setContact] = useState<ContactSettings | null>(null);
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(API.contact, {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (cancelled) return;
        if (!res.ok) {
          setAvailable(false);
          setLoaded(true);
          return;
        }
        const data = (await res.json().catch(() => null)) as ContactSettingsResponse | null;
        if (!data || !data.contact) {
          setAvailable(false);
          setLoaded(true);
          return;
        }
        setContact(data.contact);
        setPhone(data.contact.phoneE164 ?? '');
        setConsent(Boolean(data.contact.callConsent));
        setEnabled(Boolean(data.contact.callRemindersEnabled));
        setLoaded(true);
      } catch {
        if (!cancelled) {
          setAvailable(false);
          setLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available || !loaded) return null;

  const hasPhone = phone.trim().length > 0;
  const canEnable = hasPhone && consent && !saving;

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setStatus(null);

    const cleanPhone = phone.trim();
    if (cleanPhone.length > 0 && !PHONE_RE.test(cleanPhone)) {
      setError('Enter the phone number with country code, for example +919876543210.');
      return;
    }
    if (cleanPhone.length === 0 && (consent || enabled)) {
      setError('Add a phone number first, or leave call reminders off.');
      return;
    }
    if (cleanPhone.length > 0 && enabled && !consent) {
      setError('Agree to receive calls before turning on call reminders.');
      return;
    }

    const payload: UpdateContactRequest = {
      phoneE164: cleanPhone.length > 0 ? cleanPhone : null,
      callConsent: cleanPhone.length > 0 && consent,
      callRemindersEnabled: cleanPhone.length > 0 && consent && enabled,
    };

    setSaving(true);
    try {
      const res = await fetch(API.contact, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as
        | (ContactSettingsResponse & { error?: { message?: string } })
        | null;
      if (!res.ok || !data?.contact) {
        if (res.status === 404 || res.status === 405) {
          setAvailable(false);
          return;
        }
        setError(data?.error?.message || "We couldn't save your call settings just now. Please try again.");
        setSaving(false);
        return;
      }
      const next = data.contact;
      setContact(next);
      setPhone(next.phoneE164 ?? '');
      setConsent(Boolean(next.callConsent));
      setEnabled(Boolean(next.callRemindersEnabled));
      setStatus('Call settings saved.');
      setSaving(false);
    } catch {
      setError('Could not reach Elo to save your call settings. Check your connection and try again.');
      setSaving(false);
    }
  }

  return (
    <section className={styles.section} aria-labelledby={`${uid}-contact`} data-testid="contact-card">
      <h2 id={`${uid}-contact`} className={styles.sectionTitle}>
        Call reminders
      </h2>
      <p className={styles.lede}>
        Turn on a friendly call from Ollie for activities you choose. Calls are always optional, and
        your number is never shown to your Crew.
      </p>

      <form className={styles.form} onSubmit={handleSave} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-phone`}>
            Phone number
          </label>
          <input
            id={`${uid}-phone`}
            className={styles.input}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+919876543210"
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              setStatus(null);
              setError(null);
            }}
            disabled={saving}
            data-testid="contact-phone"
          />
          <p className={styles.helper}>Include the country code, for example +919876543210.</p>
        </div>

        <label className={styles.checkRow} htmlFor={`${uid}-consent`}>
          <input
            id={`${uid}-consent`}
            className={styles.checkbox}
            type="checkbox"
            checked={consent}
            onChange={(event) => {
              const next = event.target.checked;
              setConsent(next);
              if (!next) setEnabled(false);
              setStatus(null);
              setError(null);
            }}
            disabled={saving}
            data-testid="contact-consent"
          />
          <span className={styles.checkCopy}>
            <span className={styles.checkTitle}>Elo may call me at this number for activity reminders</span>
            <span className={styles.checkHint}>
              You can say do it now, later or not today on the call. Standard carrier rates may apply.
            </span>
          </span>
        </label>

        <label className={`${styles.checkRow} ${!canEnable && !enabled ? styles.checkRowMuted : ''}`} htmlFor={`${uid}-enabled`}>
          <input
            id={`${uid}-enabled`}
            className={styles.checkbox}
            type="checkbox"
            checked={enabled}
            onChange={(event) => {
              setEnabled(event.target.checked);
              setStatus(null);
              setError(null);
            }}
            disabled={saving || !hasPhone || !consent}
            data-testid="contact-enabled"
          />
          <span className={styles.checkCopy}>
            <span className={styles.checkTitle}>Call me for activity reminders</span>
            <span className={styles.checkHint}>
              Skill activities call at their time; Crew activities call 30 minutes before by default.
              Quiet hours are 8:00 am to 9:30 pm IST.
            </span>
          </span>
        </label>

        <p className={styles.callable} data-testid="contact-callable">
          {contact ? callableCopy(contact) : ''}
        </p>

        {error ? (
          <p className={styles.error} role="alert" data-testid="contact-error">
            {error}
          </p>
        ) : null}
        {status ? (
          <p className={styles.status} role="status" data-testid="contact-status">
            {status}
          </p>
        ) : null}

        <div className={styles.actions}>
          <Button type="submit" variant="primary" size="md" disabled={saving} data-testid="contact-save">
            {saving ? 'Saving…' : 'Save call settings'}
          </Button>
        </div>
      </form>
    </section>
  );
}
