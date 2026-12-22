import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type LiveServerMessage,
} from '@google/genai';
import { attachRemoteControlHub } from './server/remoteControlHub.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const geminiApiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();

const ai = new GoogleGenAI({
  apiKey: geminiApiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Live API (BidiGenerateContent) requires v1beta
const liveAi = new GoogleGenAI({
  apiKey: geminiApiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const app = express();
app.use(express.json({ limit: '25mb' }));

// In-memory embedding cache keyed by item id + content hash
const embeddingCache = new Map<string, { signature: string; vector: number[] }>();

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function extractErrorInfo(err: unknown): { code?: number; status?: string; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const errObj = err as { status?: number; code?: number } | null;
  let parsedCode = typeof errObj?.status === 'number' ? errObj.status : typeof errObj?.code === 'number' ? errObj.code : undefined;
  let parsedStatus: string | undefined;
  let parsedMessage = rawMessage;

  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart));
      const inner = parsed?.error ?? parsed;
      if (typeof inner?.code === 'number') parsedCode = inner.code;
      if (typeof inner?.status === 'string') parsedStatus = inner.status;
      if (typeof inner?.message === 'string' && inner.message.trim()) {
        parsedMessage = inner.message.trim();
      }
    } catch {
      // Not valid JSON; keep raw message
    }
  }

  return { code: parsedCode, status: parsedStatus, message: parsedMessage };
}

function isTransientError(err: unknown): boolean {
  const { code, status, message } = extractErrorInfo(err);
  if (code === 503 || code === 502 || code === 504 || code === 500 || code === 429) return true;
  if (status === 'UNAVAILABLE' || status === 'INTERNAL' || status === 'DEADLINE_EXCEEDED' || status === 'RESOURCE_EXHAUSTED') return true;
  const lower = message.toLowerCase();
  return (
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed')
  );
}

async function withExponentialRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 400,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || !isTransientError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      const delay = baseDelayMs * Math.pow(2, attempt) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

async function generateTextWithFallback(
  buildRequest: (model: string, includeThinking: boolean) => Parameters<typeof ai.models.generateContent>[0],
) {
  try {
    return await withExponentialRetry(
      () => ai.models.generateContent(buildRequest('gemini-3.5-flash-lite', false)),
      2,
      400,
    );
  } catch (primaryErr) {
    try {
      return await withExponentialRetry(
        () => ai.models.generateContent(buildRequest('gemini-4-hydrogen', true)),
        1,
        400,
      );
    } catch {
      throw primaryErr;
    }
  }
}

function getApiErrorPayload(err: unknown): { status: number; message: string } {
  const { code, status, message } = extractErrorInfo(err);
  const lower = message.toLowerCase();
  if (
    !geminiApiKey ||
    code === 403 ||
    (code === 400 && message.includes('API_KEY_INVALID')) ||
    message.includes('API_KEY_INVALID') ||
    message.includes('PERMISSION_DENIED') ||
    lower.includes('api key not valid') ||
    lower.includes('pass a valid api key') ||
    lower.includes('api key is missing') ||
    lower.includes('unregistered callers')
  ) {
    return {
      status: 403,
      message: 'Gemini API key is missing or invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (code === 429 || status === 'RESOURCE_EXHAUSTED' || message.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini API quota reached. Please wait a moment and try again.',
    };
  }
  if (code === 503 || status === 'UNAVAILABLE' || lower.includes('high demand')) {
    return {
      status: 503,
      message: 'The AI model is temporarily experiencing high demand. Please retry in a few seconds.',
    };
  }
  return { status: code && code >= 400 && code < 600 ? code : 500, message };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, hasKey: Boolean(geminiApiKey) });
});

// AI Auto-Cue: analyzes live spoken phrase against service segments & library
const VALID_CUE_TYPES = new Set(['scripture', 'lyrics', 'slide', 'sermon', 'announcement']);

app.post('/api/cue', async (req, res) => {
  try {
    const { transcriptText, serviceSegments, libraryItems, activeSegmentId = '' } = req.body ?? {};
    if (!transcriptText || typeof transcriptText !== 'string' || !transcriptText.trim()) {
      return res.json({ suggestions: [] });
    }
    if (!geminiApiKey) {
      return res.status(403).json({
        error: 'Gemini API key is missing or invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const segmentsList = Array.isArray(serviceSegments) ? serviceSegments : [];
    const libraryList = Array.isArray(libraryItems) ? libraryItems : [];
    const catalogSummary = [
      ...segmentsList.map((seg: any) => ({
        source: 'segment',
        segmentId: seg.id,
        type: seg.type,
        title: seg.title,
        slides: (Array.isArray(seg.slides) ? seg.slides : []).map((sl: any, idx: number) => ({
          slideIndex: idx,
          label: sl.label,
          heading: sl.heading,
          body: sl.body?.slice(0, 180),
        })),
      })),
      ...libraryList.slice(0, 20).map((item: any) => ({
        source: 'library',
        libraryId: item.id,
        category: item.category,
        title: item.title,
        slides: (Array.isArray(item.slides) ? item.slides : []).slice(0, 8).map((sl: any, idx: number) => ({
          slideIndex: idx,
          label: sl.label,
          heading: sl.heading,
          body: sl.body?.slice(0, 180),
        })),
      })),
    ];

    const response = await generateTextWithFallback((model, includeThinking) => ({
      model,
      contents: `Spoken transcript snippet: "${transcriptText.trim()}"
Active segment ID: "${activeSegmentId}"
Available service and library catalog:
${JSON.stringify(catalogSummary)}`,
      config: {
        ...(includeThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        systemInstruction: `You are SelahCue, an expert real-time church projection cueing agent.
Analyze the spoken transcript snippet and return up to 3 high-precision screen cue suggestions.
1. If the speaker cites ANY Bible passage (e.g. "Psalm 23", "John 3:16", "Romans 8:28", "Matthew 11:28-30"), ALWAYS include an accurate Scripture slide ready to project immediately—matching an existing catalog slide if present, or drafting the exact Scripture text cleanly if it is a spontaneous callout!
2. If the speaker quotes or sings worship lyrics or transitions to a sermon point/announcement in the catalog, match the exact segmentId and slideIndex.
3. Rank confidence from 0.0 to 1.0 accurately (0.85+ only when unmistakably cited or sung).
4. Keep slide body concise (2-5 readable lines for projection).`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  type: { type: Type.STRING },
                  segmentId: { type: Type.STRING },
                  slideIndex: { type: Type.INTEGER },
                  reason: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  slide: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      label: { type: Type.STRING },
                      heading: { type: Type.STRING },
                      body: { type: Type.STRING },
                      footer: { type: Type.STRING },
                    },
                    required: ['id', 'label', 'heading', 'body', 'footer'],
                  },
                },
                required: ['id', 'title', 'subtitle', 'type', 'reason', 'confidence', 'slide'],
              },
            },
          },
          required: ['suggestions'],
        },
      },
    }));

    const parsed = JSON.parse((response.text ?? '{"suggestions":[]}').trim());
    res.json({
      suggestions: (Array.isArray(parsed.suggestions) ? parsed.suggestions : []).map((s: any) => ({
        ...s,
        type: VALID_CUE_TYPES.has(s?.type) ? s.type : 'scripture',
        source: 'transcript',
      })),
    });
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

// Semantic Search & Match using gemini-embedding-2
app.post('/api/embed-search', async (req, res) => {
  try {
    const { query, items = [] } = req.body ?? {};
    if (!query || typeof query !== 'string' || !query.trim()) {
      return res.json({ matches: [] });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.json({ matches: [] });
    }

    const queryRes = await withExponentialRetry(() =>
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: query.trim(),
      }),
    );
    const queryVec = queryRes.embeddings?.[0]?.values ?? [];

    const ranked = await Promise.all(
      items.slice(0, 40).map(async (item: any) => {
        const text = `${item.title ?? ''} ${item.subtitle ?? ''} ${item.text ?? ''}`.trim().slice(0, 2000);
        const cacheKey = String(item.id ?? text.slice(0, 40));
        const cached = embeddingCache.get(cacheKey);
        let itemVec: number[];
        if (cached && cached.signature === text) {
          itemVec = cached.vector;
        } else {
          const itemRes = await withExponentialRetry(() =>
            ai.models.embedContent({
              model: 'gemini-embedding-2',
              contents: text,
            }),
          );
          itemVec = itemRes.embeddings?.[0]?.values ?? [];
          embeddingCache.set(cacheKey, { signature: text, vector: itemVec });
        }
        const score = cosineSimilarity(queryVec, itemVec);
        return {
          ...item,
          score,
        };
      }),
    );

    ranked.sort((a, b) => b.score - a.score);
    res.json({ matches: ranked.slice(0, 8) });
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

// Online song & lyric search: fixed LRCLIB public lyrics lookup + Gemini google_search grounding fallback
function stripServerLrc(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/g, '')
        .replace(/<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g, '')
        .replace(/^\[(?:ar|ti|al|by|offset|length|re|ve):.*\]$/i, '')
        .trimEnd(),
    )
    .join('\n')
    .trim();
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

app.post('/api/lyrics/search', async (req, res) => {
  try {
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const forceWeb = Boolean(req.body?.forceWeb);
    if (!rawQuery) {
      return res.json({ lrclibMatches: [], webMatches: [], webSources: [] });
    }
    if (rawQuery.length > 200) {
      return res.status(400).json({ error: 'Search query must be 200 characters or fewer.' });
    }

    const lrclibMatches: Array<{
      id: string;
      title: string;
      artist: string;
      album: string;
      lyrics: string;
      source: 'lrclib';
      sourceUrl: string;
    }> = [];
    let lrclibError: string | null = null;

    // 1. Free public lyrics database (LRCLIB — fixed allowlisted host)
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);
      const lrcUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(rawQuery)}`;
      const lrcRes = await fetch(lrcUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SelahCue/1.0',
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (lrcRes.ok) {
        const rows = (await lrcRes.json()) as unknown;
        if (Array.isArray(rows)) {
          const seen = new Set<string>();
          for (const row of rows) {
            if (!row || typeof row !== 'object') continue;
            const rec = row as Record<string, unknown>;
            if (rec.instrumental === true) continue;
            const title = typeof rec.trackName === 'string' ? rec.trackName.trim() : '';
            const artist = typeof rec.artistName === 'string' ? rec.artistName.trim() : '';
            const album = typeof rec.albumName === 'string' ? rec.albumName.trim() : '';
            const plain = typeof rec.plainLyrics === 'string' ? rec.plainLyrics.trim() : '';
            const synced = typeof rec.syncedLyrics === 'string' ? stripServerLrc(rec.syncedLyrics) : '';
            const lyrics = plain || synced;
            if (!title || !lyrics) continue;

            const dedupeKey = `${title.toLowerCase()}|${artist.toLowerCase()}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);

            const idNum = typeof rec.id === 'number' ? rec.id : lrclibMatches.length + 1;
            lrclibMatches.push({
              id: `lrclib-${idNum}`,
              title,
              artist,
              album,
              lyrics,
              source: 'lrclib',
              sourceUrl: `https://lrclib.net/api/get/${encodeURIComponent(String(idNum))}`,
            });
            if (lrclibMatches.length >= 6) break;
          }
        }
      } else {
        lrclibError = `Lyrics database returned HTTP ${lrcRes.status}.`;
      }
    } catch {
      lrclibError = 'Unable to reach the free lyrics database right now.';
    }

    // 2. AI Web Search grounding (when LRCLIB returns few/no hits or explicitly requested)
    const webMatches: Array<{
      id: string;
      title: string;
      artist: string;
      summary: string;
      lyricHint: string;
      source: 'web';
      sourceUrl?: string;
    }> = [];
    const webSources: Array<{ url: string; title: string }> = [];
    let webError: string | null = null;

    if ((forceWeb || lrclibMatches.length < 2) && geminiApiKey) {
      try {
        const interaction = await withExponentialRetry(
          () =>
            ai.interactions.create({
              model: 'gemini-helium',
              input: `Find worship songs, gospel songs, or classic hymns matching this query: "${rawQuery}".
Return ONLY a JSON array (up to 4 items) with no extra prose. Each item must have:
- "title": string (exact song title)
- "artist": string (artist, band, or hymn writer)
- "summary": string (1 short sentence describing the song theme/match)
- "lyricHint": string (a short 1-2 line recognizable chorus/opening snippet OR empty string if unavailable; if the song is a verified public-domain hymn you may include its public-domain verse text)
- "sourceUrl": string (official or lyric page URL found in search results, or empty string)`,
              system_instruction:
                'You are SelahCue, a church worship music researcher. Ground every match in live Google Search results. Never invent fake song titles, fake lyrics, or fake URLs.',
              tools: [{ type: 'google_search' }],
              store: false,
            }),
          1,
          500,
        );

        const seenUrls = new Set<string>();
        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'text') {
                for (const ann of block.annotations ?? []) {
                  if (
                    ann.type === 'url_citation' &&
                    typeof ann.url === 'string' &&
                    isSafeHttpUrl(ann.url) &&
                    !seenUrls.has(ann.url)
                  ) {
                    seenUrls.add(ann.url);
                    webSources.push({
                      url: ann.url,
                      title: (typeof ann.title === 'string' && ann.title.trim()) || ann.url,
                    });
                  }
                }
              }
            }
          }
        }

        const rawText = (interaction.output_text || '').trim();
        const jsonMatch = rawText.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (Array.isArray(parsed)) {
            parsed.slice(0, 4).forEach((item, idx) => {
              if (!item || typeof item !== 'object') return;
              const rec = item as Record<string, unknown>;
              const title = typeof rec.title === 'string' ? rec.title.trim() : '';
              if (!title) return;
              const artist = typeof rec.artist === 'string' ? rec.artist.trim() : '';
              const summary = typeof rec.summary === 'string' ? rec.summary.trim() : '';
              const lyricHint = typeof rec.lyricHint === 'string' ? rec.lyricHint.trim() : '';
              const candUrl =
                typeof rec.sourceUrl === 'string' && isSafeHttpUrl(rec.sourceUrl.trim())
                  ? rec.sourceUrl.trim()
                  : webSources[idx]?.url;
              webMatches.push({
                id: `web-${idx}-${Date.now()}`,
                title,
                artist,
                summary,
                lyricHint,
                source: 'web',
                sourceUrl: candUrl,
              });
            });
          }
        }
      } catch (err) {
        const info = getApiErrorPayload(err);
        webError = info.message;
      }
    } else if ((forceWeb || lrclibMatches.length < 2) && !geminiApiKey) {
      webError = 'Gemini API key is not configured for AI web search fallback.';
    }

    res.json({
      lrclibMatches,
      webMatches,
      webSources: webSources.slice(0, 6),
      lrclibError,
      webError,
    });
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

// Pre-recorded audio transcription with gemini-3.5-transcribe + slide extraction
app.post('/api/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/mp3' } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Missing audioBase64 payload.' });
    }

    const transcribeRes = await withExponentialRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe this church service or sermon audio accurately with punctuation.',
            },
          ],
        },
      }),
    );

    const transcript = (transcribeRes.text ?? '').trim();
    if (!transcript) {
      return res.json({ transcript: '', extractedSlides: [] });
    }

    const extractRes = await generateTextWithFallback((model, includeThinking) => ({
      model,
      contents: `Extract key projection slides (Scripture verses referenced, worship song moments, or key sermon takeaways) from this transcript:\n\n${transcript}`,
      config: {
        ...(includeThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            extractedSlides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  label: { type: Type.STRING },
                  heading: { type: Type.STRING },
                  body: { type: Type.STRING },
                  footer: { type: Type.STRING },
                },
                required: ['id', 'label', 'heading', 'body', 'footer'],
              },
            },
          },
          required: ['extractedSlides'],
        },
      },
    }));

    const parsed = JSON.parse((extractRes.text ?? '{"extractedSlides":[]}').trim());
    res.json({
      transcript,
      extractedSlides: parsed.extractedSlides ?? [],
    });
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

// Service Timekeeper & Pacing Advisor
app.post('/api/pacing', async (req, res) => {
  try {
    const { serviceTitle = 'Sunday Service', targetEndTime = '11:30 AM', varianceSec = 0, remainingSegments = [] } = req.body ?? {};
    const response = await generateTextWithFallback((model, includeThinking) => ({
      model,
      contents: `Service: ${serviceTitle}
Target End Time: ${targetEndTime}
Current Schedule Variance (positive = ahead, negative = behind in seconds): ${varianceSec}
Remaining Segments:
${JSON.stringify(remainingSegments)}`,
      config: {
        ...(includeThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        systemInstruction: `You are a live worship service timekeeper advisor.
Given the current schedule variance in seconds and the remaining segments, recommend practical duration adjustments (in integer seconds, >= 60s per segment) so the service ends smoothly on time. Keep the summary concise and encouraging.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            statusLabel: { type: Type.STRING },
            adjustments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  segmentId: { type: Type.STRING },
                  segmentTitle: { type: Type.STRING },
                  currentDurationSec: { type: Type.INTEGER },
                  recommendedDurationSec: { type: Type.INTEGER },
                  rationale: { type: Type.STRING },
                },
                required: [
                  'segmentId',
                  'segmentTitle',
                  'currentDurationSec',
                  'recommendedDurationSec',
                  'rationale',
                ],
              },
            },
          },
          required: ['summary', 'statusLabel', 'adjustments'],
        },
      },
    }));

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

// Quick Slide / Scripture / Lyric Builder
app.post('/api/generate-slides', async (req, res) => {
  try {
    const { prompt, mode = 'slide' } = req.body ?? {};
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Prompt is required.' });
    }

    const response = await generateTextWithFallback((model, includeThinking) => ({
      model,
      contents: `Mode: ${mode}\nRequest: ${prompt}`,
      config: {
        ...(includeThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        systemInstruction: `You create crisp, sanctuary-ready projection slides for Scripture, song lyrics, or sermon points.
Split long passages or songs into clean 2-4 line slides so congregants can read them easily from the back row.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            type: { type: Type.STRING },
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  label: { type: Type.STRING },
                  heading: { type: Type.STRING },
                  body: { type: Type.STRING },
                  footer: { type: Type.STRING },
                },
                required: ['id', 'label', 'heading', 'body', 'footer'],
              },
            },
          },
          required: ['title', 'subtitle', 'type', 'slides'],
        },
      },
    }));

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

// Multi-turn Service Copilot Chat
app.post('/api/chat', async (req, res) => {
  try {
    const { message, history = [], serviceContext = '' } = req.body ?? {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message is required.' });
    }

    const formattedHistory = Array.isArray(history)
      ? history.slice(-12).map((msg: any) => ({
          role: msg.role === 'model' ? 'model' : 'user',
          parts: [{ text: String(msg.text ?? '') }],
        }))
      : [];

    const chatSystemInstruction = `You are SelahCue Copilot, an experienced church media director, worship planner, and liturgical assistant.
Active service context:
${serviceContext}

Help the operator find matching Scriptures, format worship lyrics into clean projection stanzas, adjust service pacing, and draft announcement or sermon slides.
Be concise, practical, and warm. When the user explicitly asks to create or format slides/Scripture/lyrics to add to the service, ALSO include a fenced \`\`\`json-slides block containing: {"title":"...","type":"scripture|lyrics|slide|sermon|announcement","slides":[{"id":"s1","label":"Slide 1","heading":"...","body":"...","footer":"..."}]} right at the end of your reply so the operator can insert them in one click.`;

    const runChat = async (model: string, includeThinking: boolean) => {
      const chat = ai.chats.create({
        model,
        history: formattedHistory,
        config: {
          ...(includeThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          systemInstruction: chatSystemInstruction,
        },
      });
      return chat.sendMessage({ message });
    };

    let response;
    try {
      response = await withExponentialRetry(() => runChat('gemini-3.5-flash-lite', false), 2, 400);
    } catch (primaryErr) {
      try {
        response = await withExponentialRetry(() => runChat('gemini-4-hydrogen', true), 1, 400);
      } catch {
        throw primaryErr;
      }
    }

    const rawText = (response.text ?? '').trim();

    let suggestedSlides: any = undefined;
    let cleanReply = rawText;
    const match = rawText.match(/```json-slides\s*([\s\S]*?)```/i);
    if (match) {
      try {
        suggestedSlides = JSON.parse(match[1].trim());
        cleanReply = rawText.replace(match[0], '').trim();
      } catch {
        // Ignore malformed optional block
      }
    }

    res.json({ reply: cleanReply, suggestedSlides });
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

// Shared Gemini Live session connector used by both HTTP+SSE and WebSocket bridges
async function connectLiveSession(
  mode: 'transcribe' | 'translate',
  opts: { targetLang?: string; voice?: string },
  emit: (payload: Record<string, unknown>) => void,
  onUnexpectedClose: (reason?: string) => void,
) {
  const isTranslate = mode === 'translate';
  const targetLang = String(opts.targetLang || 'es');
  const voice = String(opts.voice || '');

  return withExponentialRetry(() =>
    liveAi.live.connect({
      model: isTranslate ? 'gemini-4-live-translate' : 'gemini-3.5-transcribe-live',
      config: isTranslate
        ? {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: { targetLanguageCode: targetLang, echoTargetLanguage: false },
            ...(voice
              ? { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
              : {}),
          }
        : {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: { languageCodes: [] },
          },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent as any;
          if (!content) return;
          if (isTranslate) {
            if (content.inputTranscription?.text) emit({ inputTranscript: content.inputTranscription.text });
            if (content.outputTranscription?.text) emit({ outputTranscript: content.outputTranscription.text });
            for (const part of content.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) emit({ audio: part.inlineData.data });
            }
            if (content.interrupted) emit({ interrupted: true });
          } else {
            if (content.interimInputTranscription?.text) {
              emit({ interimTranscript: content.interimInputTranscription.text });
            }
            if (content.inputTranscription?.text) {
              emit({ transcript: content.inputTranscription.text });
            }
          }
        },
        onerror: (err: unknown) => emit({ error: getApiErrorPayload(err).message }),
        onclose: (event: any) => onUnexpectedClose(event?.reason || ''),
      },
    }),
  );
}

// HTTP + SSE Live Session Bridge (fallback when WebSocket upgrades are blocked by proxies)
interface HttpLiveSession {
  id: string;
  session: any;
  clients: Set<express.Response>;
  bufferedEvents: Array<Record<string, unknown>>;
  closed: boolean;
  lastActivity: number;
}

const httpLiveSessions = new Map<string, HttpLiveSession>();

function closeHttpLiveSession(id: string) {
  const entry = httpLiveSessions.get(id);
  if (!entry) return;
  entry.closed = true;
  httpLiveSessions.delete(id);
  try {
    entry.session?.close?.();
  } catch {
    // Ignore close error
  }
  for (const client of entry.clients) {
    try {
      client.end();
    } catch {
      // Ignore end error
    }
  }
  entry.clients.clear();
}

setInterval(() => {
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const [id, entry] of httpLiveSessions.entries()) {
    if (entry.lastActivity < cutoff) closeHttpLiveSession(id);
  }
}, 60 * 1000);

function pushHttpLiveEvent(entry: HttpLiveSession, payload: Record<string, unknown>) {
  if (entry.closed) return;
  if (entry.clients.size === 0) {
    if (entry.bufferedEvents.length < 100) entry.bufferedEvents.push(payload);
    return;
  }
  const line = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of entry.clients) {
    try {
      res.write(line);
    } catch {
      entry.clients.delete(res);
    }
  }
}

app.post('/api/live-session/start', async (req, res) => {
  try {
    if (!geminiApiKey) {
      return res.status(403).json({
        error: 'Gemini API key is missing or invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
      });
    }
    const mode = req.body?.mode === 'translate' ? 'translate' : 'transcribe';
    const { targetLang = 'es', voice = '' } = req.body ?? {};
    const sessionId = `ls-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const entry: HttpLiveSession = {
      id: sessionId,
      session: null,
      clients: new Set(),
      bufferedEvents: [],
      closed: false,
      lastActivity: Date.now(),
    };

    entry.session = await connectLiveSession(
      mode,
      { targetLang, voice },
      (payload) => pushHttpLiveEvent(entry, payload),
      (reason) => {
        if (entry.closed) return;
        pushHttpLiveEvent(entry, {
          error: reason
            ? getApiErrorPayload(new Error(reason)).message
            : 'Live audio session ended.',
        });
        closeHttpLiveSession(sessionId);
      },
    );

    if (entry.closed) {
      entry.session?.close?.();
      return res.status(410).json({ error: 'Live session closed during setup.' });
    }

    httpLiveSessions.set(sessionId, entry);
    res.json({ sessionId, ready: true, mode });
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/live-session/:id/events', (req, res) => {
  const entry = httpLiveSessions.get(req.params.id);
  if (!entry || entry.closed) {
    return res.status(404).json({ error: 'Live session not found.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  entry.lastActivity = Date.now();
  entry.clients.add(res);

  res.write(`data: ${JSON.stringify({ ready: true })}\n\n`);
  for (const evt of entry.bufferedEvents.splice(0)) {
    res.write(`data: ${JSON.stringify(evt)}\n\n`);
  }

  req.on('close', () => {
    entry.clients.delete(res);
  });
});

app.post('/api/live-session/:id/audio', (req, res) => {
  const entry = httpLiveSessions.get(req.params.id);
  if (!entry || entry.closed || !entry.session) {
    return res.status(404).json({ error: 'Live session closed.' });
  }

  entry.lastActivity = Date.now();
  const { audio, chunks } = req.body ?? {};
  const list: string[] = Array.isArray(chunks) ? chunks : audio ? [audio] : [];

  try {
    for (const chunk of list) {
      if (typeof chunk === 'string' && chunk.length > 0) {
        entry.session.sendRealtimeInput({
          audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
        });
      }
    }
    res.json({ ok: true });
  } catch (err) {
    const { status, message } = getApiErrorPayload(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/live-session/:id/stop', (req, res) => {
  closeHttpLiveSession(req.params.id);
  res.json({ ok: true });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const remoteHub = attachRemoteControlHub(app, () => Number(process.env.PORT) || 3000);

server.on('upgrade', (request, socket, head) => {
  const reqUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  if (remoteHub.handleUpgrade(request, socket, head, reqUrl)) {
    return;
  }
  if (reqUrl.pathname === '/ws/transcribe' || reqUrl.pathname === '/ws/translate') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, reqUrl);
    });
  } else {
    socket.destroy();
  }
});

wss.on('connection', async (clientWs: WebSocket, _req: http.IncomingMessage, reqUrl: URL) => {
  let session: any = null;
  let closed = false;
  const pendingAudioChunks: string[] = [];

  const safeSend = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  clientWs.on('message', (data) => {
    try {
      const parsed = JSON.parse(data.toString());
      if (parsed.audio) {
        if (session) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (pendingAudioChunks.length < 40) {
          pendingAudioChunks.push(parsed.audio);
        }
      }
    } catch {
      // Ignore malformed chunks
    }
  });

  clientWs.on('close', () => {
    closed = true;
    try {
      session?.close?.();
    } catch {
      // Ignore close error
    }
  });

  try {
    if (!geminiApiKey) {
      safeSend({
        error: 'Gemini API key is missing or invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
      });
      clientWs.close();
      return;
    }

    const mode = reqUrl.pathname === '/ws/translate' ? 'translate' : 'transcribe';
    const targetLang = reqUrl.searchParams.get('targetLang') || 'es';
    const voice = reqUrl.searchParams.get('voice') || '';

    session = await connectLiveSession(
      mode,
      { targetLang, voice },
      safeSend,
      (reason) => {
        if (closed) return;
        safeSend({
          error: reason
            ? getApiErrorPayload(new Error(reason)).message
            : 'Live audio session ended.',
        });
        closed = true;
        clientWs.close();
      },
    );

    if (closed) {
      session?.close?.();
      return;
    }
    for (const chunk of pendingAudioChunks.splice(0)) {
      session.sendRealtimeInput({
        audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
      });
    }
    safeSend({ ready: true, mode, ...(mode === 'translate' ? { targetLang } : {}) });
  } catch (err) {
    safeSend({ error: getApiErrorPayload(err).message });
    clientWs.close();
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`SelahCue server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
