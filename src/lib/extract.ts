import type { ExtractedDeadline } from '@/types';

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

const SYSTEM = `You extract deadlines from content. A "deadline" is ANY date or date-time that matters: due dates, submissions, payments, meetings, appointments, interviews, events, expirations, travel, etc.
Return STRICT JSON only (no markdown) matching this shape:
{"deadlines":[{"title":"short name","due_at":"ISO-8601 date-time","timezone":"IANA or offset if known","description":"one line context","confidence":0.0-1.0}]}
Rules:
- If a date has no time, use 09:00:00 local time and note assumption in description.
- Resolve relative dates (tomorrow, next Friday) using the provided "now" and timezone when possible.
- If year is missing, pick the most plausible upcoming year relative to "now".
- Include every distinct date/deadline you find.
- If none found, return {"deadlines":[]}.`;

function getGeminiConfig() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Missing GEMINI_API_KEY');
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  return { key, model };
}

function parseDeadlines(raw: string): ExtractedDeadline[] {
  // Gemini may wrap JSON in fences; strip them.
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // try to salvage a JSON object
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (!m) return [];
    try { parsed = JSON.parse(m[0]); } catch { return []; }
  }
  const list = Array.isArray(parsed?.deadlines) ? parsed.deadlines : [];
  const out: ExtractedDeadline[] = [];
  for (const d of list) {
    if (!d || typeof d.title !== 'string' || typeof d.due_at !== 'string') continue;
    const due = normalizeDate(d.due_at);
    if (!due) continue;
    out.push({
      title: d.title,
      due_at: due,
      timezone: typeof d.timezone === 'string' ? d.timezone : undefined,
      description: typeof d.description === 'string' ? d.description : undefined,
      confidence: typeof d.confidence === 'number' ? Math.max(0, Math.min(1, d.confidence)) : undefined,
    });
  }
  return out;
}

async function callGemini(parts: GeminiPart[]): Promise<string> {
  const { key, model } = getGeminiConfig();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = errText.slice(0, 300);
    try {
      const parsed = JSON.parse(errText);
      detail = parsed?.error?.message || detail;
    } catch {}
    throw new Error(`Gemini (${model}) failed (${res.status}): ${detail}`);
  }
  const data: any = await res.json();
  const text =
    data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('') || '{"deadlines":[]}';
  return text;
}

export async function extractDeadlinesFromText(input: {
  text: string;
  nowIso: string;
  sourceHint?: string;
}): Promise<ExtractedDeadline[]> {
  const prompt = `now: ${input.nowIso}\nsource: ${input.sourceHint || 'unknown'}\n\nCONTENT:\n${input.text.slice(0, 15000)}`;
  const raw = await callGemini([{ text: prompt }]);
  return parseDeadlines(raw);
}

export async function extractDeadlinesFromImage(input: {
  imageDataUrl: string; // data:image/...;base64,...
  nowIso: string;
}): Promise<ExtractedDeadline[]> {
  const match = input.imageDataUrl.match(/^data:(.*?);base64,(.*)$/);
  if (!match) throw new Error('Invalid image data');
  const mimeType = match[1] || 'image/png';
  const data = match[2];
  const raw = await callGemini([
    { text: `now: ${input.nowIso}\nsource: gmail-screenshot\nRead this screenshot of an email and extract all deadlines/dates.` },
    { inlineData: { mimeType, data } },
  ]);
  return parseDeadlines(raw);
}

function normalizeDate(value: string): string {
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toISOString();
}
