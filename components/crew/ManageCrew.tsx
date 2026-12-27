'use client';

import { useState, type FormEvent } from 'react';
import { API, type CrewInvite, type RenameCrewResponse, type RotateInviteResponse } from '@/lib/contracts';
import styles from './ManageCrew.module.css';

export interface ManageCrewProps {
  crewName: string;
  inviteCode: string | null;
  preview?: boolean;
  onRenamed: (name: string) => void;
  onInviteRotated: (invite: CrewInvite) => void;
}

/**
 * Admin-only Crew management on the Crew tab: rename the Crew (PATCH /api/crews) and
 * regenerate the invite code (POST /api/crews/invite { rotate: true }). The old code stops
 * working immediately; members already in the Crew are unaffected.
 */
export function ManageCrew({
  crewName,
  inviteCode,
  preview = false,
  onRenamed,
  onInviteRotated,
}: ManageCrewProps) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(crewName);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [rotating, setRotating] = useState(false);
  const [rotateBusy, setRotateBusy] = useState(false);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (nameBusy) return;
    const clean = name.trim().replace(/\s+/g, ' ');
    if (clean.length < 2) {
      setNameError('Give your Crew a name (at least 2 characters).');
      return;
    }
    if (clean.length > 40) {
      setNameError('Keep the Crew name to 40 characters or fewer.');
      return;
    }
    if (clean === crewName) {
      setRenaming(false);
      return;
    }
    setNameError(null);
    setNotice(null);
    if (preview) {
      onRenamed(clean);
      setName(clean);
      setRenaming(false);
      setNotice('Crew renamed.');
      return;
    }
    setNameBusy(true);
    try {
      const res = await fetch(API.crews.create, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: clean }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<RenameCrewResponse> & { error?: { message?: string } })
        | null;
      if (!res.ok || !data?.crew) {
        setNameError(data?.error?.message || "We couldn't rename your Crew. Please try again.");
        setNameBusy(false);
        return;
      }
      onRenamed(data.crew.name);
      setName(data.crew.name);
      setRenaming(false);
      setNameBusy(false);
      setNotice('Crew renamed.');
    } catch {
      setNameError('Could not reach Elo. Check your connection and try again.');
      setNameBusy(false);
    }
  }

  async function rotateInvite() {
    if (rotateBusy) return;
    setRotateError(null);
    setNotice(null);
    if (preview) {
      const code = `ELO${Math.floor(1000 + Math.random() * 9000)}`;
      onInviteRotated({
        code,
        path: `/join/${code}`,
        url: `https://elo-lyart-ten.vercel.app/join/${code}`,
        shareText: `Join ${crewName} on Elo with code ${code}`,
      });
      setRotating(false);
      setNotice('New invite code created. The old code no longer works.');
      return;
    }
    setRotateBusy(true);
    try {
      const res = await fetch(API.crews.invite, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rotate: true }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<RotateInviteResponse> & { error?: { message?: string } })
        | null;
      if (!res.ok || !data?.invite) {
        setRotateError(data?.error?.message || "We couldn't create a new invite code. Please try again.");
        setRotateBusy(false);
        return;
      }
      onInviteRotated(data.invite);
      setRotating(false);
      setRotateBusy(false);
      setNotice('New invite code created. The old code no longer works.');
    } catch {
      setRotateError('Could not reach Elo. Check your connection and try again.');
      setRotateBusy(false);
    }
  }

  return (
    <div className={styles.manage} data-testid="crew-manage">
      <p className={styles.kicker}>Manage Crew · Admin</p>
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}

      {renaming ? (
        <form className={styles.form} onSubmit={saveName}>
          <label className={styles.label} htmlFor="crew-rename-input">
            New Crew name
          </label>
          <div className={styles.inputRow}>
            <input
              id="crew-rename-input"
              className={styles.input}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(null);
              }}
              maxLength={40}
              disabled={nameBusy}
              data-testid="crew-rename-input"
            />
            <button
              type="submit"
              className={styles.primaryBtn}
              disabled={nameBusy || !name.trim() || name.trim() === crewName}
              data-testid="crew-rename-save"
            >
              {nameBusy ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => {
                setRenaming(false);
                setNameError(null);
              }}
              disabled={nameBusy}
            >
              Cancel
            </button>
          </div>
          {nameError ? (
            <p className={styles.error} role="alert">
              {nameError}
            </p>
          ) : null}
        </form>
      ) : (
        <div className={styles.row}>
          <div>
            <p className={styles.rowTitle}>Crew name</p>
            <p className={styles.rowSub}>{crewName}</p>
          </div>
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => {
              setName(crewName);
              setNameError(null);
              setRenaming(true);
            }}
            data-testid="crew-rename-open"
          >
            Rename
          </button>
        </div>
      )}

      <div className={styles.row}>
        <div>
          <p className={styles.rowTitle}>Invite code</p>
          <p className={styles.rowSub}>
            {inviteCode ? `Current code ${inviteCode}` : 'No active invite code'}
          </p>
        </div>
        {rotating ? (
          <div className={styles.confirmRow}>
            <span className={styles.confirmText}>Old code stops working.</span>
            <button
              type="button"
              className={styles.dangerBtn}
              onClick={() => void rotateInvite()}
              disabled={rotateBusy}
              data-testid="crew-rotate-confirm"
            >
              {rotateBusy ? 'Creating…' : 'Create new code'}
            </button>
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => setRotating(false)}
              disabled={rotateBusy}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => {
              setRotateError(null);
              setRotating(true);
            }}
            data-testid="crew-rotate-open"
          >
            Regenerate
          </button>
        )}
      </div>
      {rotateError ? (
        <p className={styles.error} role="alert">
          {rotateError}
        </p>
      ) : null}
    </div>
  );
}
