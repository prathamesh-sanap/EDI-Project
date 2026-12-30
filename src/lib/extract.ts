import type { ExtractedDeadline } from '@/types';

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

type AttemptResult =
  | { ok: true; text: string }
  | { ok: false; status: number; detail: string; retryDelayMs: number };

const GEMINI_BASE = process.env.GEMINI_API_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const BACKOFF_MS = [800, 2_000, 4_000]; // 3 retries with increasing delays
const MAX_ATTEMPT_MS = 10_000;
const FALLBACK_RESERVE_MS = 6_000;
export const EXTRACTION_BUDGET_MS = 24_000; // per-email slice; keeps the whole scan under Vercel's 60s limit

// Cached per serverless instance only; never persisted.
let fallbackAvailability: { key: string; expiresAt: number; available: boolean } | null = null;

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
  if (!key) throw new Error("The AI reader isn't configured (missing Gemini API key).");
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  return { key, model };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function friendlyStatus(status: number, detail: string): string {
  if (status === 429) return 'Gemini is rate-limiting requests right now';
  if (status === 503 || status === 504) return 'Gemini is temporarily unavailable';
  if (status === 401 || status === 403 || /api key not valid/i.test(detail)) {
    return 'the Gemini API key is invalid or lacks access';
  }
  if (status === 404) return 'the Gemini model is not available for this API key';
  if (status === 0) return 'Gemini could not be reached (network timeout)';
  return `Gemini returned an error (${status})`;
}

function isRetryable(status: number): boolean {
  // Includes our own client-side abort (504), which Gemini's high latency can trigger.
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 0;
}

/** Reads Retry-After or Gemini's error.details[].retryDelay (e.g. "2.5s") so we never retry too early. */
function parseRetryDelayMs(headers: Headers, errText: string): number {
  const header = headers.get('retry-after');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
    const until = Date.parse(header);
    if (!isNaN(until)) return Math.max(0, until - Date.now());
  }
  try {
    const details = JSON.parse(errText)?.error?.details;
    if (Array.isArray(details)) {
      for (const d of details) {
        const raw = d?.retryDelay;
        if (typeof raw === 'string') {
          const m = raw.match(/^([\d.]+)\s*(ms|s)?$/i);
          if (m) {
            const n = Number(m[1]);
            if (Number.isFinite(n)) return Math.round(m[2]?.toLowerCase() === 'ms' ? n : n * 1000);
          }
        } else if (typeof raw === 'number' && Number.isFinite(raw)) {
          return Math.round(raw * 1000); // protobuf Duration seconds
        }
      }
    }
  } catch {}
  return 0;
}

async function tryGeminiModel(
  key: string,
  model: string,
  parts: GeminiPart[],
  timeoutMs: number
): Promise<AttemptResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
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
      return {
        ok: false,
        status: res.status,
        detail,
        retryDelayMs: parseRetryDelayMs(res.headers, errText),
      };
    }
    const data: any = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('') || '{"deadlines":[]}';
    return { ok: true, text };
  } catch (e: any) {
    const aborted = e?.name === 'AbortError' || /abort/i.test(e?.message || '');
    return {
      ok: false,
      status: aborted ? 504 : 0,
      detail: aborted ? 'request timed out' : e?.message || 'network error',
      retryDelayMs: 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Checks directly against Google whether the fallback model is enabled for this specific API key. */
async function isFallbackAvailable(key: string, deadline: number): Promise<boolean> {
  const now = Date.now();
  if (fallbackAvailability && fallbackAvailability.key === key && fallbackAvailability.expiresAt > now) {
    return fallbackAvailability.available;
  }
  const remaining = deadline - now;
  if (remaining < 1000) {
    throw new Error('Ran out of time before checking the backup model.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(3_000, remaining));
  try {
    const url = `${GEMINI_BASE}/models/${FALLBACK_MODEL}?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (res.ok) {
      fallbackAvailability = { key, expiresAt: Date.now() + 5 * 60_000, available: true };
      return true;
    }
    if (res.status === 404 || res.status === 403) {
      fallbackAvailability = { key, expiresAt: Date.now() + 5 * 60_000, available: false };
      return false;
    }
    throw new Error(`could not verify backup model (HTTP ${res.status})`);
  } catch (e: any) {
    if (e?.message?.startsWith('could not verify')) throw e;
    throw new Error('could not verify backup model (network error)');
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(parts: GeminiPart[], deadline: number): Promise<string> {
  const { key, model: primaryModel } = getGeminiConfig();
  const primaryCutoff = deadline - FALLBACK_RESERVE_MS;
  let last: AttemptResult = { ok: false, status: 0, detail: 'no attempt', retryDelayMs: 0 };
  let retries = 0;

  // Initial attempt + up to 3 retries for 429/503/504/timeouts, honouring Gemini's retry delay.
  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
    const remainingPrimary = primaryCutoff - Date.now();
    if (remainingPrimary < 1000) break;

    const result = await tryGeminiModel(key, primaryModel, parts, Math.min(MAX_ATTEMPT_MS, remainingPrimary));
    if (result.ok) return result.text;
    last = result;
    console.warn(
      `Gemini ${primaryModel} attempt ${attempt + 1} failed (${result.status}): ${result.detail}` +
        (result.retryDelayMs ? ` [retryDelay=${result.retryDelayMs}ms]` : '')
    );

    if (!isRetryable(result.status) && result.status !== 404) break;
    if (attempt === BACKOFF_MS.length) break;

    // Never retry sooner than Gemini asked, and keep our own increasing backoff.
    const delay = Math.max(BACKOFF_MS[attempt], result.retryDelayMs);
    if (Date.now() + delay > primaryCutoff) {
      console.warn(`Gemini asked for ${delay}ms; not enough time to retry within this scan slice`);
      break;
    }
    retries = attempt + 1;
    await sleep(delay);
  }

  // Auth / bad-request errors won't be fixed by a different model.
  if (
    last.status === 401 ||
    last.status === 403 ||
    (last.status === 400 && /api key not valid/i.test(last.detail))
  ) {
    throw new Error(
      `The AI reader couldn't finish (${friendlyStatus(last.status, last.detail)}). Please check the Gemini API key in Vercel.`
    );
  }

  // Fallback to gemini-3.5-flash-lite, but only if this API key can actually use it.
  let fallbackAvailable: boolean;
  try {
    fallbackAvailable = await isFallbackAvailable(key, deadline);
  } catch (e: any) {
    console.error('Fallback availability check failed', e);
    throw new Error(
      `The AI reader couldn't finish (${friendlyStatus(last.status, last.detail)}) and couldn't check the backup model. Please try again in a minute.`
    );
  }

  if (!fallbackAvailable) {
    console.error('Fallback model not available to key', { primaryModel, fallbackModel: FALLBACK_MODEL, last });
    throw new Error(
      `The AI reader is temporarily unavailable (${friendlyStatus(last.status, last.detail)}), and the backup model (${FALLBACK_MODEL}) is not enabled for your Gemini API key. Please try again in a minute.`
    );
  }

  const remainingForFallback = deadline - Date.now();
  if (remainingForFallback < 1000) {
    throw new Error('The AI reader ran out of time. Please try again in a minute.');
  }

  const fallback = await tryGeminiModel(key, FALLBACK_MODEL, parts, Math.min(MAX_ATTEMPT_MS, remainingForFallback));
  if (fallback.ok) {
    console.info(`Gemini succeeded with fallback model ${FALLBACK_MODEL} after ${retries} retry(s)`);
    return fallback.text;
  }

  console.error('Fallback model failed', {
    model: FALLBACK_MODEL,
    status: fallback.status,
    detail: fallback.detail,
    retryDelayMs: fallback.retryDelayMs,
  });
  throw new Error(
    `The AI reader couldn't finish after ${retries} retry(s) and the backup model (${friendlyStatus(fallback.status, fallback.detail)}). Please try again in a minute.`
  );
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

export async function extractDeadlinesFromText(input: {
  text: string;
  nowIso: string;
  sourceHint?: string;
  deadline?: number;
}): Promise<ExtractedDeadline[]> {
  const prompt = `now: ${input.nowIso}\nsource: ${input.sourceHint || 'unknown'}\n\nCONTENT:\n${input.text.slice(0, 15000)}`;
  const raw = await callGemini([{ text: prompt }], input.deadline ?? Date.now() + EXTRACTION_BUDGET_MS);
  return parseDeadlines(raw);
}

export async function extractDeadlinesFromImage(input: {
  imageDataUrl: string; // data:image/...;base64,...
  nowIso: string;
  deadline?: number;
}): Promise<ExtractedDeadline[]> {
  const match = input.imageDataUrl.match(/^data:(.*?);base64,(.*)$/);
  if (!match) throw new Error('Invalid image data');
  const mimeType = match[1] || 'image/png';
  const data = match[2];
  const raw = await callGemini(
    [
      { text: `now: ${input.nowIso}\nsource: gmail-screenshot\nRead this screenshot of an email and extract all deadlines/dates.` },
      { inlineData: { mimeType, data } },
    ],
    input.deadline ?? Date.now() + EXTRACTION_BUDGET_MS
  );
  return parseDeadlines(raw);
}

function normalizeDate(value: string): string {
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toISOString();
}
