import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { google } from 'googleapis';
import { authOptions, getAuthedEmail } from '@/lib/auth';
import { getGoogleClientForUser } from '@/lib/google';
import { getSupabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const email = getAuthedEmail(session);
  if (!email) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { id } = body as any;
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  const supabase = getSupabaseAdmin();
  const { data: deadline, error } = await supabase
    .from('deadlines')
    .select('*')
    .eq('id', id)
    .eq('user_email', email)
    .single();

  if (error || !deadline) return NextResponse.json({ error: 'Deadline not found' }, { status: 404 });
  if (deadline.status === 'added' && deadline.calendar_event_id) {
    return NextResponse.json({ ok: true, already: true, eventId: deadline.calendar_event_id });
  }

  try {
    const auth = await getGoogleClientForUser(email);
    const calendar = google.calendar({ version: 'v3', auth });

    const due = new Date(deadline.due_at);
    const end = new Date(due.getTime() + 30 * 60 * 1000); // 30 min default
    const descriptionParts = [
      deadline.description || '',
      deadline.source_link ? `Source: ${deadline.source_link}` : '',
      `Extracted by Deadline Extractor (${deadline.source})`,
    ].filter(Boolean);

    const event = await calendar.events.insert({
      calendarId: 'primary',
      requestBody: {
        summary: deadline.title,
        description: descriptionParts.join('\n'),
        start: { dateTime: due.toISOString() },
        end: { dateTime: end.toISOString() },
        source: deadline.source_link
          ? { title: 'Source email', url: deadline.source_link }
          : undefined,
      },
    });

    const eventId = event.data.id || null;
    await supabase
      .from('deadlines')
      .update({ status: 'added', calendar_event_id: eventId })
      .eq('id', id)
      .eq('user_email', email);

    return NextResponse.json({ ok: true, eventId });
  } catch (e: any) {
    console.error('calendar add error', e);
    return NextResponse.json({ error: e?.message || 'Failed to add to calendar' }, { status: 500 });
  }
}
