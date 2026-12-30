'use client';

import { useEffect, useMemo, useState } from 'react';
import { signOut } from 'next-auth/react';
import type { Deadline } from '@/types';

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toLocalInputValue(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = d.getFullYear();
  const mm = pad(d.getMonth() + 1);
  const dd = pad(d.getDate());
  const hh = pad(d.getHours());
  const mi = pad(d.getMinutes());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

export default function DashboardClient({ email, name }: { email: string; name: string }) {
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanStatus, setScanStatus] = useState<{ kind: 'idle' | 'loading' | 'ok' | 'error'; msg: string }>({ kind: 'idle', msg: '' });
  const [uploadStatus, setUploadStatus] = useState<{ kind: 'idle' | 'loading' | 'ok' | 'error'; msg: string }>({ kind: 'idle', msg: '' });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/deadlines', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load');
      setDeadlines(data.deadlines || []);
    } catch (e: any) {
      setScanStatus({ kind: 'error', msg: e.message || 'Failed to load deadlines' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const pending = useMemo(() => deadlines.filter(d => d.status === 'pending'), [deadlines]);
  const handled = useMemo(() => deadlines.filter(d => d.status !== 'pending'), [deadlines]);

  async function scanGmail() {
    setScanStatus({ kind: 'loading', msg: 'Checking your recent unread emails...' });
    try {
      const res = await fetch('/api/scan', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      await load();
      if (!res.ok || data.ok === false || data.error) {
        const parts = [data.error || `Scan failed (${res.status})`];
        if (data.added) parts.push(`Saved ${data.added} deadline(s) from the emails that succeeded.`);
        if (data.timedOut) parts.push('Remaining unread emails were left for your next scan.');
        setScanStatus({ kind: 'error', msg: parts.join(' ') });
        return;
      }
      setScanStatus({ kind: 'ok', msg: `Scanned ${data.scanned} new email(s) and found ${data.added} deadline(s).` });
    } catch (e: any) {
      setScanStatus({ kind: 'error', msg: e.message || 'Scan failed' });
    }
  }

  async function uploadScreenshot(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setUploadStatus({ kind: 'error', msg: 'Pick a screenshot image first.' }); return; }
    setUploadStatus({ kind: 'loading', msg: 'Reading the screenshot...' });
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/extract-screenshot', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setUploadStatus({ kind: 'ok', msg: `Found ${data.found} deadline(s) in the screenshot. Review them below.` });
      setFile(null);
      (e.target as HTMLFormElement).reset();
      await load();
    } catch (err: any) {
      setUploadStatus({ kind: 'error', msg: err.message || 'Upload failed' });
    }
  }

  async function addToCalendar(id: string) {
    setBusyId(id);
    try {
      const res = await fetch('/api/calendar/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add to calendar');
      await load();
    } catch (e: any) {
      alert(e.message || 'Failed to add to calendar');
    } finally {
      setBusyId(null);
    }
  }

  async function dismiss(id: string) {
    setBusyId(id);
    try {
      const res = await fetch('/api/deadlines', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'dismiss' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to dismiss');
      await load();
    } catch (e: any) {
      alert(e.message || 'Failed to dismiss');
    } finally {
      setBusyId(null);
    }
  }

  async function saveEdit(id: string, title: string, dueLocal: string) {
    setBusyId(id);
    try {
      const due_at = dueLocal ? new Date(dueLocal).toISOString() : undefined;
      const res = await fetch('/api/deadlines', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'update', title, due_at }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');
      await load();
    } catch (e: any) {
      alert(e.message || 'Failed to save');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="header">
        <div className="brand">
          <div className="logo">D</div>
          <div>
            <h1>Deadline Extractor</h1>
            <p>Signed in as {name ? `${name} (${email})` : email}</p>
          </div>
        </div>
        <div className="row">
          <button className="btn secondary" onClick={() => signOut({ callbackUrl: '/' })}>Sign out</button>
        </div>
      </div>

      <div className="grid">
        <div className="card">
          <h2>Scan your Gmail</h2>
          <p className="muted">Looks through your recent unread inbox emails and pulls out anything with a date (deadlines, meetings, appointments, etc.). Nothing is added to your calendar until you approve it.</p>
          <button className="btn" onClick={scanGmail} disabled={scanStatus.kind === 'loading'}>
            {scanStatus.kind === 'loading' ? 'Scanning...' : 'Scan recent unread emails'}
          </button>
          <div className={`status ${scanStatus.kind === 'error' ? 'error' : scanStatus.kind === 'ok' ? 'success' : ''}`}>
            {scanStatus.msg}
          </div>
          <div className="notice">Tip: if this is your first time, make sure you granted Gmail and Calendar access when signing in. If it fails, sign out and sign in again.</div>
        </div>

        <div className="card">
          <h2>Upload a Gmail screenshot</h2>
          <p className="muted">Upload a screenshot of an email. We&apos;ll read it and extract the dates/deadlines. The screenshot is <strong>not saved</strong> after reading.</p>
          <form onSubmit={uploadScreenshot}>
            <div className="row">
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <button className="btn" type="submit" disabled={uploadStatus.kind === 'loading'}>
                {uploadStatus.kind === 'loading' ? 'Reading...' : 'Extract from screenshot'}
              </button>
            </div>
          </form>
          <div className={`status ${uploadStatus.kind === 'error' ? 'error' : uploadStatus.kind === 'ok' ? 'success' : ''}`}>
            {uploadStatus.msg}
          </div>
          <div className="notice">For best results, make sure the date and subject are clearly visible in the screenshot.</div>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div>
            <h2 style={{ marginBottom: 4 }}>Deadlines to review</h2>
            <p className="muted" style={{ marginBottom: 0 }}>Approve to add to your main Google Calendar, or dismiss if it&apos;s not right.</p>
          </div>
          <button className="btn secondary small" onClick={load} disabled={loading}>{loading ? 'Refreshing...' : 'Refresh'}</button>
        </div>

        {pending.length === 0 ? (
          <div className="empty">{loading ? 'Loading...' : 'No pending deadlines. Scan your inbox or upload a screenshot to find some.'}</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>What</th>
                  <th>When</th>
                  <th>Source</th>
                  <th>Confidence</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((d) => (
                  <PendingRow
                    key={d.id}
                    d={d}
                    busy={busyId === d.id}
                    onAdd={() => addToCalendar(d.id)}
                    onDismiss={() => dismiss(d.id)}
                    onSave={(title, dueLocal) => saveEdit(d.id, title, dueLocal)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>History</h2>
        <p className="muted">Items you already added or dismissed.</p>
        {handled.length === 0 ? (
          <div className="empty">Nothing here yet.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>What</th>
                  <th>When</th>
                  <th>Source</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {handled.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{d.title}</div>
                      {d.description ? <div style={{ color: '#5f6b7a', fontSize: 12, marginTop: 4 }}>{d.description}</div> : null}
                    </td>
                    <td>{fmtDate(d.due_at)}</td>
                    <td>
                      <span className="badge">{d.source}</span>
                      {d.source_link ? (
                        <div style={{ marginTop: 4 }}>
                          <a href={d.source_link} target="_blank" rel="noreferrer">Open email</a>
                        </div>
                      ) : null}
                    </td>
                    <td><span className={`badge ${d.status}`}>{d.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function PendingRow({ d, busy, onAdd, onDismiss, onSave }: {
  d: Deadline;
  busy: boolean;
  onAdd: () => void;
  onDismiss: () => void;
  onSave: (title: string, dueLocal: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(d.title);
  const [dueLocal, setDueLocal] = useState(toLocalInputValue(d.due_at));

  useEffect(() => {
    setTitle(d.title);
    setDueLocal(toLocalInputValue(d.due_at));
  }, [d.title, d.due_at]);

  return (
    <tr>
      <td style={{ minWidth: 220 }}>
        {editing ? (
          <input className="title-input" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        ) : (
          <div style={{ fontWeight: 600 }}>{d.title}</div>
        )}
        {d.description ? <div style={{ color: '#5f6b7a', fontSize: 12, marginTop: 4 }}>{d.description}</div> : null}
      </td>
      <td style={{ minWidth: 210 }}>
        {editing ? (
          <input type="datetime-local" value={dueLocal} onChange={(e) => setDueLocal(e.target.value)} />
        ) : (
          fmtDate(d.due_at)
        )}
      </td>
      <td>
        <span className="badge">{d.source}</span>
        {d.source_link ? (
          <div style={{ marginTop: 4 }}>
            <a href={d.source_link} target="_blank" rel="noreferrer">Open email</a>
          </div>
        ) : null}
      </td>
      <td>{typeof d.confidence === 'number' ? `${Math.round(d.confidence * 100)}%` : '-'}</td>
      <td style={{ minWidth: 220 }}>
        <div className="row">
          {editing ? (
            <>
              <button className="btn small" disabled={busy} onClick={() => { onSave(title, dueLocal); setEditing(false); }}>Save</button>
              <button className="btn secondary small" disabled={busy} onClick={() => { setEditing(false); setTitle(d.title); setDueLocal(toLocalInputValue(d.due_at)); }}>Cancel</button>
            </>
          ) : (
            <>
              <button className="btn small" disabled={busy} onClick={onAdd}>{busy ? '...' : 'Add to Calendar'}</button>
              <button className="btn secondary small" disabled={busy} onClick={() => setEditing(true)}>Edit</button>
              <button className="btn danger small" disabled={busy} onClick={onDismiss}>Dismiss</button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}
