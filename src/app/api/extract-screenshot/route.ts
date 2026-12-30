import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions, getAuthedEmail } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { EXTRACTION_BUDGET_MS, extractDeadlinesFromImage } from '@/lib/extract';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const email = getAuthedEmail(session);
  if (!email) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'No image file uploaded' }, { status: 400 });
    }
    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'File must be an image' }, { status: 400 });
    }
    // Limit size (~6MB)
    if (file.size > 6 * 1024 * 1024) {
      return NextResponse.json({ error: 'Image too large (max 6MB)' }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const base64 = bytes.toString('base64');
    const dataUrl = `data:${file.type};base64,${base64}`;

    const nowIso = new Date().toISOString();
    const extracted = await extractDeadlinesFromImage({
      imageDataUrl: dataUrl,
      nowIso,
      deadline: Date.now() + EXTRACTION_BUDGET_MS,
    });

    // We intentionally do NOT store the screenshot. Only extracted data is saved.
    const supabase = getSupabaseAdmin();
    let added = 0;
    for (const d of extracted) {
      const { error } = await supabase.from('deadlines').insert({
        user_email: email,
        source: 'screenshot',
        source_id: null,
        source_link: null,
        title: d.title,
        due_at: d.due_at,
        timezone: d.timezone || null,
        description: d.description || 'Extracted from uploaded screenshot',
        confidence: d.confidence ?? null,
        status: 'pending',
      });
      if (!error) added++;
    }

    return NextResponse.json({ ok: true, found: extracted.length, added, deadlines: extracted });
  } catch (e: any) {
    console.error('extract-screenshot error', e);
    return NextResponse.json({ error: e?.message || 'Failed to extract from screenshot' }, { status: 500 });
  }
}
