import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { google } from 'googleapis';
import { authOptions, getAuthedEmail } from '@/lib/auth';
import { getGoogleClientForUser, gmailLink } from '@/lib/google';
import { getSupabaseAdmin } from '@/lib/supabase';
import { EXTRACTION_BUDGET_MS, extractDeadlinesFromText } from '@/lib/extract';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Keep the whole scan inside Vercel's 60s limit with margin for Gmail/Supabase calls.
const SCAN_BUDGET_MS = 48_000;
const EMAIL_PACING_MS = 800; // process emails one at a time, with a short pause between them

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeBody(data: string | undefined): string {
  if (!data) return '';
  // Gmail uses base64url
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b64, 'base64').toString('utf-8');
}

function getPlainText(payload: any): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBody(payload.body.data);
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    // crude html strip as fallback
    return decodeBody(payload.body.data)
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (Array.isArray(payload.parts)) {
    // prefer text/plain
    const plain = payload.parts.find((p: any) => p.mimeType === 'text/plain');
    if (plain) return getPlainText(plain);
    for (const p of payload.parts) {
      const t = getPlainText(p);
      if (t) return t;
    }
  }
  return '';
}

function headerValue(headers: any[], name: string): string {
  const h = (headers || []).find((x: any) => x.name?.toLowerCase() === name.toLowerCase());
  return h?.value || '';
}

export async function POST() {
  const session = await getServerSession(authOptions);
  const email = getAuthedEmail(session);
  if (!email) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  try {
    const auth = await getGoogleClientForUser(email);
    const gmail = google.gmail({ version: 'v1', auth });
    const supabase = getSupabaseAdmin();

    // Recent unread messages in inbox
    const list = await gmail.users.messages.list({
      userId: 'me',
      q: 'in:inbox is:unread newer_than:30d',
      maxResults: 10,
    });

    const messages = list.data.messages || [];
    if (messages.length === 0) {
      return NextResponse.json({ ok: true, scanned: 0, added: 0, message: 'No recent unread messages found.' });
    }

    let scanned = 0;
    let added = 0;
    const nowIso = new Date().toISOString();
    const scanDeadline = Date.now() + SCAN_BUDGET_MS;
    const failures: { messageId: string; error: string }[] = [];
    let timedOut = false;

    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m.id) continue;
      // Stop before the function times out; emails already saved stay saved,
      // and the rest are left untouched so the next scan can retry them.
      if (Date.now() > scanDeadline - 6_000) {
        timedOut = true;
        break;
      }
      if (i > 0) {
        await sleep(Math.min(EMAIL_PACING_MS, Math.max(0, scanDeadline - Date.now() - 1_000)));
      }
      const emailDeadline = Math.min(scanDeadline, Date.now() + EXTRACTION_BUDGET_MS);
      // dedupe by gmail message id
      const { data: existing } = await supabase
        .from('deadlines')
        .select('id')
        .eq('user_email', email)
        .eq('source', 'gmail')
        .eq('source_id', m.id)
        .limit(1);
      if (existing && existing.length > 0) continue;

      const full = await gmail.users.messages.get({
        userId: 'me',
        id: m.id,
        format: 'full',
      });
      scanned++;
      const headers = full.data.payload?.headers || [];
      const subject = headerValue(headers as any[], 'Subject') || '(no subject)';
      const from = headerValue(headers as any[], 'From');
      const date = headerValue(headers as any[], 'Date');
      const body = getPlainText(full.data.payload) || full.data.snippet || '';
      const content = `Subject: ${subject}\nFrom: ${from}\nDate: ${date}\n\n${body}`;

      let extracted: Awaited<ReturnType<typeof extractDeadlinesFromText>> = [];
      try {
        extracted = await extractDeadlinesFromText({ text: content, nowIso, sourceHint: 'gmail', deadline: emailDeadline });
      } catch (e: any) {
        // Do NOT insert any record or "processed" marker for this email when AI extraction fails,
        // so a later scan can retry it. Report the AI error to the user.
        const errMsg = e?.message || 'Unknown AI extraction error';
        console.error('Extract failed for message', m.id, e);
        failures.push({ messageId: m.id, error: errMsg });
        continue;
      }

      for (const d of extracted) {
        const { error: insErr } = await supabase.from('deadlines').insert({
          user_email: email,
          source: 'gmail',
          source_id: m.id,
          source_link: gmailLink(m.id),
          title: d.title,
          due_at: d.due_at,
          timezone: d.timezone || null,
          description: d.description || `From: ${from} | Subject: ${subject}`,
          confidence: d.confidence ?? null,
          status: 'pending',
        });
        if (!insErr) added++;
      }
    }

    if (timedOut) {
      failures.push({
        messageId: 'scan-time-budget',
        error: 'Scan paused to stay within the server time limit. Remaining unread emails were not marked as processed and will be retried next time.',
      });
    }

    if (failures.length > 0) {
      const summary = `We couldn't read ${failures.length} email(s): ${failures[0].error}`;
      return NextResponse.json(
        { ok: false, error: summary, scanned, added, failures, timedOut },
        { status: added === 0 ? 502 : 200 }
      );
    }

    return NextResponse.json({ ok: true, scanned, added });
  } catch (e: any) {
    console.error('scan error', e);
    return NextResponse.json({ error: e?.message || 'Scan failed' }, { status: 500 });
  }
}
