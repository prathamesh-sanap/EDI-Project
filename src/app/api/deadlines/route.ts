import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions, getAuthedEmail } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';

export async function GET() {
  const session = await getServerSession(authOptions);
  const email = getAuthedEmail(session);
  if (!email) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('deadlines')
    .select('*')
    .eq('user_email', email)
    .order('due_at', { ascending: true })
    .limit(200);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ deadlines: data ?? [] });
}

export async function PATCH(req: Request) {
  const session = await getServerSession(authOptions);
  const email = getAuthedEmail(session);
  if (!email) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const { id, action, title, due_at } = body as any;
  if (!id || !action) return NextResponse.json({ error: 'Missing id or action' }, { status: 400 });

  const supabase = getSupabaseAdmin();
  if (action === 'dismiss') {
    const { error } = await supabase
      .from('deadlines')
      .update({ status: 'dismissed' })
      .eq('id', id)
      .eq('user_email', email);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === 'update') {
    const patch: any = {};
    if (typeof title === 'string' && title.trim()) patch.title = title.trim();
    if (typeof due_at === 'string' && due_at) patch.due_at = due_at;
    const { error } = await supabase
      .from('deadlines')
      .update(patch)
      .eq('id', id)
      .eq('user_email', email);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
