import OpenAI from 'openai';
import { z } from 'zod';
import type { ExtractedDeadline } from '@/types';

const ExtractedSchema = z.object({
  deadlines: z.array(
    z.object({
      title: z.string().min(1),
      due_at: z.string().min(1), // ISO 8601
      timezone: z.string().optional(),
      description: z.string().optional(),
      confidence: z.number().min(0).max(1).optional(),
    })
  ),
});

function getClient() {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Missing OPENAI_API_KEY');
  return new OpenAI({ apiKey: key });
}

const SYSTEM = `You extract deadlines from content. A "deadline" is ANY date or date-time that matters: due dates, submissions, payments, meetings, appointments, interviews, events, expirations, travel, etc.
Return STRICT JSON only (no markdown) matching this shape:
{"deadlines":[{"title":"short name","due_at":"ISO-8601 date-time","timezone":"IANA or offset if known","description":"one line context","confidence":0.0-1.0}]}
Rules:
- If a date has no time, use 09:00:00 local time and note assumption in description.
- Resolve relative dates (tomorrow, next Friday) using the provided "now" and timezone when possible.
- If year is missing, pick the most plausible upcoming year relative to "now".
- Include every distinct date/deadline you find.
- If none found, return {"deadlines":[]}.`;

export async function extractDeadlinesFromText(input: {
  text: string;
  nowIso: string;
  sourceHint?: string;
}): Promise<ExtractedDeadline[]> {
  const client = getClient();
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const resp = await client.chat.completions.create({
    model,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `now: ${input.nowIso}\nsource: ${input.sourceHint || 'unknown'}\n\nCONTENT:\n${input.text.slice(0, 15000)}`,
      },
    ],
  });
  const raw = resp.choices[0]?.message?.content || '{"deadlines":[]}';
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const safe = ExtractedSchema.safeParse(parsed);
  if (!safe.success) return [];
  // Normalize/filter dates
  return safe.data.deadlines
    .map((d) => ({ ...d, due_at: normalizeDate(d.due_at) }))
    .filter((d): d is ExtractedDeadline => !!d.due_at);
}

export async function extractDeadlinesFromImage(input: {
  imageDataUrl: string; // data:image/...;base64,...
  nowIso: string;
}): Promise<ExtractedDeadline[]> {
  const client = getClient();
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const resp = await client.chat.completions.create({
    model,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: [
          { type: 'text', text: `now: ${input.nowIso}\nsource: gmail-screenshot\nRead this screenshot of an email and extract all deadlines/dates.` },
          { type: 'image_url', image_url: { url: input.imageDataUrl } },
        ] as any,
      },
    ],
  });
  const raw = resp.choices[0]?.message?.content || '{"deadlines":[]}';
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  const safe = ExtractedSchema.safeParse(parsed);
  if (!safe.success) return [];
  return safe.data.deadlines
    .map((d) => ({ ...d, due_at: normalizeDate(d.due_at) }))
    .filter((d): d is ExtractedDeadline => !!d.due_at);
}

function normalizeDate(value: string): string {
  // Accept ISO or anything Date can parse; return ISO or empty string.
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toISOString();
}
