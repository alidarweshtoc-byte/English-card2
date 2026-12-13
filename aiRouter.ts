import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export interface AiRouterMeta {
  provider: string;
  model: string;
  fallbackUsed?: boolean;
}

export interface TextRouterParams {
  prompt: string;
  systemInstruction?: string;
  responseSchema?: unknown;
  jsonMode?: boolean;
  timeoutMs?: number;
  label?: string;
}

export interface MultimodalRouterParams {
  contents: unknown;
  systemInstruction?: string;
  responseSchema?: unknown;
  jsonMode?: boolean;
  timeoutMs?: number;
  label?: string;
}

export interface ChatTurnMessage {
  role: 'user' | 'model';
  text: string;
}

interface OpenAiCompatProvider {
  id: 'groq' | 'cerebras' | 'openrouter' | 'mistral';
  baseUrl: string;
  apiKey: string;
  models: string[];
  extraHeaders?: Record<string, string>;
}

const GEMINI_TEXT_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
const GEMINI_TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const;
const GEMINI_STT_MODELS = [
  'gemini-3.5-transcribe',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

const PLACEHOLDER_KEYS = new Set([
  '',
  'YOUR_API_KEY',
  'MY_GEMINI_API_KEY',
  'REPLACE_ME',
]);

// Per-engine cooldown store: slotId -> { blockedUntilMs, reason }
const engineCooldowns = new Map<string, { blockedUntilMs: number; reason: string }>();
const geminiClientCache = new Map<string, GoogleGenAI>();
const geminiTtsClientCache = new Map<string, GoogleGenAI>();

function fingerprintSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex').slice(0, 10);
}

export function getConfiguredGeminiKeys(): string[] {
  const combined = [
    process.env.GEMINI_API_KEY || '',
    process.env.GEMINI_API_KEYS || '',
    process.env.GEMINI_BACKUP_API_KEY || '',
  ]
    .join(',')
    .split(/[\s,;]+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 8 && !PLACEHOLDER_KEYS.has(k));

  return Array.from(new Set(combined));
}

export function hasConfiguredGeminiKey(): boolean {
  return getConfiguredGeminiKeys().length > 0;
}

export function getGeminiClientForKey(apiKey: string): GoogleGenAI {
  const cached = geminiClientCache.get(apiKey);
  if (cached) return cached;
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  geminiClientCache.set(apiKey, client);
  return client;
}

export function getGeminiTtsClientForKey(apiKey: string): GoogleGenAI {
  const cached = geminiTtsClientCache.get(apiKey);
  if (cached) return cached;
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  geminiTtsClientCache.set(apiKey, client);
  return client;
}

export function getPrimaryGeminiClient(): GoogleGenAI {
  const keys = getConfiguredGeminiKeys();
  if (keys.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured in environment variables.');
  }
  return getGeminiClientForKey(keys[0]);
}

function getOpenAiCompatProviders(): OpenAiCompatProvider[] {
  const providers: OpenAiCompatProvider[] = [];

  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey && !PLACEHOLDER_KEYS.has(groqKey)) {
    providers.push({
      id: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
      models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    });
  }

  const cerebrasKey = (process.env.CEREBRAS_API_KEY || '').trim();
  if (cerebrasKey && !PLACEHOLDER_KEYS.has(cerebrasKey)) {
    providers.push({
      id: 'cerebras',
      baseUrl: 'https://api.cerebras.ai/v1',
      apiKey: cerebrasKey,
      models: ['llama-3.3-70b'],
    });
  }

  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (openRouterKey && !PLACEHOLDER_KEYS.has(openRouterKey)) {
    providers.push({
      id: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: openRouterKey,
      models: ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemma-3-27b-it:free'],
      extraHeaders: {
        'HTTP-Referer': process.env.APP_URL || 'https://localhost:3000',
        'X-Title': 'English Card Learning App',
      },
    });
  }

  const mistralKey = (process.env.MISTRAL_API_KEY || '').trim();
  if (mistralKey && !PLACEHOLDER_KEYS.has(mistralKey)) {
    providers.push({
      id: 'mistral',
      baseUrl: 'https://api.mistral.ai/v1',
      apiKey: mistralKey,
      models: ['mistral-small-latest'],
    });
  }

  return providers;
}

export function hasAnyTextAiConfigured(): boolean {
  return getConfiguredGeminiKeys().length > 0 || getOpenAiCompatProviders().length > 0;
}

function isSlotInCooldown(slotId: string): boolean {
  const entry = engineCooldowns.get(slotId);
  if (!entry) return false;
  if (Date.now() >= entry.blockedUntilMs) {
    engineCooldowns.delete(slotId);
    return false;
  }
  return true;
}

function getSlotCooldownReason(slotId: string): string | null {
  const entry = engineCooldowns.get(slotId);
  if (!entry) return null;
  if (Date.now() >= entry.blockedUntilMs) {
    engineCooldowns.delete(slotId);
    return null;
  }
  return entry.reason;
}

function markSlotCooldown(slotId: string, seconds: number, reason: string): void {
  const boundedSec = Math.max(4, Math.min(86400, Math.ceil(seconds)));
  engineCooldowns.set(slotId, {
    blockedUntilMs: Date.now() + boundedSec * 1000,
    reason,
  });
}

export function extractRetryAfterSecondsFromError(error: unknown): number {
  const errObj = error as { message?: string; retryAfterSeconds?: number };
  if (typeof errObj?.retryAfterSeconds === 'number' && errObj.retryAfterSeconds > 0) {
    return Math.min(errObj.retryAfterSeconds, 86400);
  }
  const message = errObj?.message || (error instanceof Error ? error.message : String(error ?? ''));

  const retryJsonMatch = message.match(/"retryDelay"\s*:\s*"([0-9.]+)s"/i);
  if (retryJsonMatch) {
    const parsed = Math.ceil(Number(retryJsonMatch[1]));
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(parsed, 86400);
    }
  }

  const humanMatch = message.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?([0-9.]+)s/i);
  if (humanMatch) {
    const hours = Number(humanMatch[1] || 0);
    const mins = Number(humanMatch[2] || 0);
    const secs = Number(humanMatch[3] || 0);
    const total = Math.ceil(hours * 3600 + mins * 60 + secs);
    if (Number.isFinite(total) && total > 0) {
      return Math.min(total, 86400);
    }
  }

  if (/PerDay|FreeTier|daily/i.test(message)) {
    return 3600;
  }
  return 60;
}

export function classifyAiError(error: unknown): {
  status: number;
  isKeyError: boolean;
  isRateLimit: boolean;
  isTransient: boolean;
} {
  const errObj = error as { status?: number; message?: string };
  const message = errObj?.message || (error instanceof Error ? error.message : String(error ?? ''));
  const status = errObj?.status;

  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED|invalid_api_key|Incorrect API key/i.test(message)
  ) {
    return { status: 403, isKeyError: true, isRateLimit: false, isTransient: false };
  }
  if (
    status === 429 ||
    /RESOURCE_EXHAUSTED|rate_limit|too many requests|quota|\b429\b/i.test(message)
  ) {
    return { status: 429, isKeyError: false, isRateLimit: true, isTransient: true };
  }
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|timed out|timeout|ECONNRESET|fetch failed|overloaded/i.test(message)
  ) {
    return { status: status || 503, isKeyError: false, isRateLimit: false, isTransient: true };
  }
  return { status: status || 500, isKeyError: false, isRateLimit: false, isTransient: false };
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label = 'operation'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function stripMarkdownJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export function parseJsonSafe<T>(raw: string): T {
  const cleaned = stripMarkdownJsonFences(raw);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1)) as T;
    }
    throw new Error('Model did not return valid JSON.');
  }
}

async function callGeminiTextModel(
  apiKey: string,
  model: string,
  contents: unknown,
  config: Record<string, unknown> | undefined,
  timeoutMs: number,
  label: string
): Promise<string> {
  const ai = getGeminiClientForKey(apiKey);
  const effectiveConfig = config ? { ...config } : undefined;
  if (effectiveConfig && model === 'gemini-3.1-flash-lite' && 'thinkingConfig' in effectiveConfig) {
    delete effectiveConfig.thinkingConfig;
  }
  const response = await withTimeout(
    ai.models.generateContent({
      model,
      contents: contents as never,
      config: effectiveConfig as never,
    }),
    timeoutMs,
    `${label}:${model}`
  );
  return (response.text ?? '').trim();
}

async function callOpenAiCompatChat(
  provider: OpenAiCompatProvider,
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { jsonMode?: boolean; timeoutMs: number; label: string }
): Promise<string> {
  const body: Record<string, unknown> = {
    model,
    messages,
  };
  if (options.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
      ...(provider.extraHeaders || {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(options.timeoutMs),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`${provider.id} HTTP ${res.status}: ${text.slice(0, 300)}`) as Error & {
      status?: number;
      retryAfterSeconds?: number;
    };
    err.status = res.status;
    const retryHeader = Number(res.headers.get('retry-after') || '0');
    if (Number.isFinite(retryHeader) && retryHeader > 0) {
      err.retryAfterSeconds = retryHeader;
    }
    throw err;
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = (data.choices?.[0]?.message?.content ?? '').trim();
  if (!content) {
    throw new Error(`${provider.id} returned empty text.`);
  }
  return content;
}

function handleSlotError(slotId: string, err: unknown): void {
  const classified = classifyAiError(err);
  if (classified.isRateLimit) {
    const retrySec = extractRetryAfterSecondsFromError(err);
    markSlotCooldown(slotId, retrySec, 'rate_limit');
  } else if (classified.isKeyError) {
    markSlotCooldown(slotId, 1800, 'invalid_key');
  } else if (classified.isTransient) {
    markSlotCooldown(slotId, 8, 'transient');
  }
}

function buildGeminiConfigForModel(
  model: string,
  params: {
    systemInstruction?: string;
    jsonMode?: boolean;
    responseSchema?: unknown;
  }
): Record<string, unknown> | undefined {
  const config: Record<string, unknown> = {};
  if (model === 'gemini-4-hydrogen') {
    config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }
  if (params.systemInstruction) {
    config.systemInstruction = params.systemInstruction;
  }
  if (params.jsonMode) {
    config.responseMimeType = 'application/json';
  }
  if (params.responseSchema) {
    config.responseSchema = params.responseSchema;
  }
  return Object.keys(config).length > 0 ? config : undefined;
}

/**
 * Generates text/JSON using smart cooldown-aware rotation across:
 * 1. All configured Gemini keys x Gemini text models (gemini-4-hydrogen, gemini-3.1-flash-lite)
 * 2. All configured free-tier OpenAI-compatible external providers (Groq, Cerebras, OpenRouter, Mistral)
 */
export async function generateTextWithRouter(
  params: TextRouterParams
): Promise<{ text: string; meta: AiRouterMeta }> {
  const timeoutMs = params.timeoutMs ?? 15000;
  const label = params.label ?? 'ai-text';
  const geminiKeys = getConfiguredGeminiKeys();
  const compatProviders = getOpenAiCompatProviders();

  let lastError: unknown = new Error('NO_AI_ENGINE_CONFIGURED');
  const transientSkipped: Array<{ key: string; model: string; slotId: string }> = [];

  // 1. Rotate through Gemini (key x model) slots skipping cooled-down ones
  for (const key of geminiKeys) {
    const keyFp = fingerprintSecret(key);
    for (const model of GEMINI_TEXT_MODELS) {
      const slotId = `gemini:${keyFp}:${model}`;
      if (isSlotInCooldown(slotId)) {
        if (getSlotCooldownReason(slotId) === 'transient') {
          transientSkipped.push({ key, model, slotId });
        }
        continue;
      }

      const config = buildGeminiConfigForModel(model, params);

      try {
        const text = await callGeminiTextModel(
          key,
          model,
          params.prompt,
          config,
          timeoutMs,
          label
        );
        if (!text) {
          throw new Error(`Empty response from ${model}`);
        }
        return { text, meta: { provider: 'gemini', model } };
      } catch (err) {
        lastError = err;
        handleSlotError(slotId, err);
      }
    }
  }

  // 2. Rotate through external OpenAI-compatible free providers (if configured in Secrets)
  for (const provider of compatProviders) {
    for (const model of provider.models) {
      const slotId = `${provider.id}:${model}`;
      if (isSlotInCooldown(slotId)) continue;

      const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
      const sysParts = [params.systemInstruction || ''];
      if (params.jsonMode) {
        sysParts.push(
          'CRITICAL: Return ONLY valid JSON matching the requested fields cleanly, without markdown fences or extra commentary.'
        );
      }
      const sys = sysParts.filter(Boolean).join('\n\n').trim();
      if (sys) {
        messages.push({ role: 'system', content: sys });
      }
      messages.push({ role: 'user', content: params.prompt });

      try {
        const text = await callOpenAiCompatChat(provider, model, messages, {
          jsonMode: params.jsonMode,
          timeoutMs,
          label,
        });
        return { text, meta: { provider: provider.id, model } };
      } catch (err) {
        lastError = err;
        handleSlotError(slotId, err);
      }
    }
  }

  // 3. If no external provider resolved and some Gemini slots were only in brief transient cooldown, probe the first one
  if (transientSkipped.length > 0) {
    const probe = transientSkipped[0];
    try {
      const text = await callGeminiTextModel(
        probe.key,
        probe.model,
        params.prompt,
        buildGeminiConfigForModel(probe.model, params),
        Math.min(timeoutMs, 8000),
        label
      );
      if (text) {
        engineCooldowns.delete(probe.slotId);
        return { text, meta: { provider: 'gemini', model: probe.model, fallbackUsed: true } };
      }
    } catch (err) {
      lastError = err;
      handleSlotError(probe.slotId, err);
    }
  }

  throw lastError;
}

/**
 * Generates parsed JSON cleanly with automatic multi-engine rotation.
 */
export async function generateJsonWithRouter<T>(
  params: Omit<TextRouterParams, 'jsonMode'>
): Promise<{ data: T; meta: AiRouterMeta }> {
  const { text, meta } = await generateTextWithRouter({
    ...params,
    jsonMode: true,
  });
  const data = parseJsonSafe<T>(text);
  return { data, meta };
}

/**
 * Multimodal generation (PDF / Images / YouTube / Audio clips) across Gemini keys & free models.
 */
export async function generateMultimodalWithRouter(
  params: MultimodalRouterParams
): Promise<{ text: string; meta: AiRouterMeta }> {
  const timeoutMs = params.timeoutMs ?? 25000;
  const label = params.label ?? 'ai-multimodal';
  const geminiKeys = getConfiguredGeminiKeys();

  let lastError: unknown = new Error('NO_GEMINI_KEY_FOR_MULTIMODAL');
  const transientCandidates: Array<{ key: string; model: string; slotId: string }> = [];

  for (const key of geminiKeys) {
    const keyFp = fingerprintSecret(key);
    for (const model of GEMINI_TEXT_MODELS) {
      const slotId = `gemini:${keyFp}:${model}`;
      if (isSlotInCooldown(slotId)) {
        if (getSlotCooldownReason(slotId) === 'transient') {
          transientCandidates.push({ key, model, slotId });
        }
        continue;
      }

      const config = buildGeminiConfigForModel(model, params);

      try {
        const text = await callGeminiTextModel(
          key,
          model,
          params.contents,
          config,
          timeoutMs,
          label
        );
        if (!text) {
          throw new Error(`Empty response from ${model}`);
        }
        return { text, meta: { provider: 'gemini', model } };
      } catch (err) {
        lastError = err;
        const classified = classifyAiError(err);
        if (classified.isTransient && !classified.isRateLimit && timeoutMs >= 7000) {
          // One brief jittered retry on momentary 503 demand spikes
          await new Promise((r) => setTimeout(r, 550));
          try {
            const retryText = await callGeminiTextModel(
              key,
              model,
              params.contents,
              config,
              Math.min(timeoutMs, 8000),
              `${label}-retry`
            );
            if (retryText) {
              return { text: retryText, meta: { provider: 'gemini', model } };
            }
          } catch (retryErr) {
            lastError = retryErr;
            handleSlotError(slotId, retryErr);
            continue;
          }
        }
        handleSlotError(slotId, err);
      }
    }
  }

  // If all slots were only in brief transient cooldown (not key error or rate limit), probe the first one live
  if (transientCandidates.length > 0) {
    const probe = transientCandidates[0];
    try {
      const text = await callGeminiTextModel(
        probe.key,
        probe.model,
        params.contents,
        buildGeminiConfigForModel(probe.model, params),
        Math.min(timeoutMs, 8000),
        `${label}-probe`
      );
      if (text) {
        engineCooldowns.delete(probe.slotId);
        return { text, meta: { provider: 'gemini', model: probe.model, fallbackUsed: true } };
      }
    } catch (err) {
      lastError = err;
      handleSlotError(probe.slotId, err);
    }
  }

  throw lastError;
}

/**
 * Streams chat chunks across:
 * 1. Gemini keys x (gemini-4-hydrogen, gemini-3.1-flash-lite)
 * 2. OpenAI-compatible SSE streaming providers (Groq, Cerebras, OpenRouter, Mistral)
 */
export async function* streamChatWithRouter(params: {
  messages: ChatTurnMessage[];
  systemInstruction: string;
}): AsyncGenerator<{ text: string; provider: string; model: string }> {
  const geminiKeys = getConfiguredGeminiKeys();
  const geminiContents = params.messages.map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  let lastError: unknown = new Error('NO_CHAT_ENGINE_AVAILABLE');

  // 1. Try Gemini streaming slots
  for (const key of geminiKeys) {
    const keyFp = fingerprintSecret(key);
    for (const model of GEMINI_TEXT_MODELS) {
      const slotId = `gemini:${keyFp}:${model}`;
      if (isSlotInCooldown(slotId)) continue;

      try {
        const ai = getGeminiClientForKey(key);
        const config: Record<string, unknown> = {
          systemInstruction: params.systemInstruction,
        };
        if (model === 'gemini-4-hydrogen') {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const stream = await withTimeout(
          ai.models.generateContentStream({
            model,
            contents: geminiContents as never,
            config: config as never,
          }),
          15000,
          `chat:${model}`
        );

        let emittedAny = false;
        for await (const chunk of stream) {
          const text = chunk.text;
          if (text) {
            emittedAny = true;
            yield { text, provider: 'gemini', model };
          }
        }
        if (emittedAny) return;
        throw new Error(`Empty stream from ${model}`);
      } catch (err) {
        lastError = err;
        handleSlotError(slotId, err);
      }
    }
  }

  // 2. Try OpenAI-compatible streaming providers
  const compatProviders = getOpenAiCompatProviders();
  const compatMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: params.systemInstruction },
    ...params.messages.map((m) => ({
      role: (m.role === 'model' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: m.text,
    })),
  ];

  for (const provider of compatProviders) {
    for (const model of provider.models) {
      const slotId = `${provider.id}:${model}`;
      if (isSlotInCooldown(slotId)) continue;

      try {
        const res = await fetch(`${provider.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${provider.apiKey}`,
            ...(provider.extraHeaders || {}),
          },
          body: JSON.stringify({
            model,
            messages: compatMessages,
            stream: true,
          }),
          signal: AbortSignal.timeout(20000),
        });

        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '');
          const err = new Error(`${provider.id} stream HTTP ${res.status}: ${text.slice(0, 200)}`) as Error & {
            status?: number;
          };
          err.status = res.status;
          throw err;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let emittedAny = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const token = parsed.choices?.[0]?.delta?.content;
              if (token) {
                emittedAny = true;
                yield { text: token, provider: provider.id, model };
              }
            } catch {
              // ignore partial SSE JSON
            }
          }
        }

        if (emittedAny) return;
        throw new Error(`Empty stream from ${provider.id}:${model}`);
      } catch (err) {
        lastError = err;
        handleSlotError(slotId, err);
      }
    }
  }

  throw lastError;
}

function stripMp3Id3Tags(buf: Buffer): Buffer {
  let start = 0;
  // Strip ID3v2 header if present
  if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const tagSize =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    if (10 + tagSize < buf.length) {
      start = 10 + tagSize;
    }
  }
  let end = buf.length;
  // Strip ID3v1 footer (128 bytes starting with "TAG")
  if (
    end - start > 128 &&
    buf[end - 128] === 0x54 &&
    buf[end - 127] === 0x41 &&
    buf[end - 126] === 0x47
  ) {
    end -= 128;
  }
  return buf.subarray(start, end);
}

function splitTtsChunkText(text: string, maxLen = 170): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  const sentences = clean.split(/(?<=[.!?؟،;:\n])\s+/);

  let current = '';
  for (const sentence of sentences) {
    const s = sentence.trim();
    if (!s) continue;
    if (s.length <= maxLen) {
      if (!current) {
        current = s;
      } else if (current.length + 1 + s.length <= maxLen) {
        current = `${current} ${s}`;
      } else {
        chunks.push(current);
        current = s;
      }
      continue;
    }

    if (current) {
      chunks.push(current);
      current = '';
    }

    const words = s.split(/\s+/);
    for (const w of words) {
      if (!current) {
        current = w.slice(0, maxLen);
      } else if (current.length + 1 + w.length <= maxLen) {
        current = `${current} ${w}`;
      } else {
        chunks.push(current);
        current = w.slice(0, maxLen);
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function splitBilingualSegments(
  text: string,
  enLangCode: 'en-US' | 'en-GB'
): Array<{ tl: string; text: string }> {
  const parts = text.split(/([\u0600-\u06FF][\u0600-\u06FF\s0-9.,!?;:،؟\-–—()«»"']*)/g);
  const merged: Array<{ tl: string; text: string }> = [];
  for (const rawPart of parts) {
    const part = rawPart.replace(/\s+/g, ' ').trim();
    if (!part) continue;
    const isArabic = /[\u0600-\u06FF]/.test(part);
    const tl = isArabic ? 'ar' : enLangCode;
    const prev = merged[merged.length - 1];
    if (prev && prev.tl === tl && prev.text.length + 1 + part.length <= 165) {
      prev.text = `${prev.text} ${part}`;
    } else {
      merged.push({ tl, text: part });
    }
  }
  return merged;
}

async function synthesizeGoogleCloudNeuralTts(params: {
  text: string;
  dialect?: 'us' | 'uk';
  language?: 'en' | 'ar' | 'bilingual';
  slow?: boolean;
}): Promise<{ audioBase64: string; mimeType: string; model: string }> {
  const enLang: 'en-US' | 'en-GB' = params.dialect === 'uk' ? 'en-GB' : 'en-US';
  const langMode = params.language ?? 'en';
  const ttsSpeed = params.slow ? '0.68' : '0.92';

  const segments: Array<{ tl: string; text: string }> =
    langMode === 'ar'
      ? splitTtsChunkText(params.text).map((c) => ({ tl: 'ar', text: c }))
      : langMode === 'bilingual'
        ? splitBilingualSegments(params.text, enLang).flatMap((seg) =>
            splitTtsChunkText(seg.text).map((c) => ({ tl: seg.tl, text: c }))
          )
        : splitTtsChunkText(params.text).map((c) => ({ tl: enLang, text: c }));

  if (segments.length === 0) {
    throw new Error('EMPTY_TTS_AUDIO');
  }

  const audioParts: Buffer[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(seg.tl)}&ttsspeed=${ttsSpeed}&q=${encodeURIComponent(seg.text)}`;
    const response = await withTimeout(
      fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
        },
      }),
      12000,
      'google-cloud-neural-tts'
    );

    if (!response.ok) {
      throw new Error(`Neural TTS HTTP ${response.status}`);
    }
    const arrayBuf = await response.arrayBuffer();
    const rawBuf = Buffer.from(arrayBuf);
    if (rawBuf.length < 128) {
      throw new Error('EMPTY_TTS_AUDIO');
    }
    audioParts.push(i === 0 ? rawBuf : stripMp3Id3Tags(rawBuf));
  }

  const combined = Buffer.concat(audioParts);
  return {
    audioBase64: combined.toString('base64'),
    mimeType: 'audio/mpeg',
    model: 'cloud-neural-tts',
  };
}

/**
 * Multi-engine TTS rotation:
 * 1. Gemini TTS across keys x ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']
 * 2. Unlimited Cloud Neural TTS (`cloud-neural-tts`) when Gemini TTS quota is exhausted or unavailable
 */
export async function generateTtsWithRouter(params: {
  text: string;
  voice: string;
  stylePrompt: string;
  dialect?: 'us' | 'uk';
  language?: 'en' | 'ar' | 'bilingual';
  slow?: boolean;
}): Promise<{ audioBase64: string; mimeType: string; model: string }> {
  const geminiKeys = getConfiguredGeminiKeys();
  let minCooldownRemainingSec = Infinity;
  let lastError: unknown = null;

  for (const key of geminiKeys) {
    const keyFp = fingerprintSecret(key);
    for (const model of GEMINI_TTS_MODELS) {
      const slotId = `tts:${keyFp}:${model}`;
      const existing = engineCooldowns.get(slotId);
      if (existing) {
        if (Date.now() < existing.blockedUntilMs) {
          const rem = Math.max(1, Math.ceil((existing.blockedUntilMs - Date.now()) / 1000));
          minCooldownRemainingSec = Math.min(minCooldownRemainingSec, rem);
          continue;
        }
        engineCooldowns.delete(slotId);
      }

      try {
        const ai = getGeminiTtsClientForKey(key);
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: params.text,
                    speechMetadata: {
                      style: params.stylePrompt,
                    },
                  },
                ],
              },
            ] as never,
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: params.voice },
                },
              },
            } as never,
          }),
          20000,
          `tts:${model}`
        );

        const part = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        const generated = part?.data;
        if (!generated) {
          throw new Error('EMPTY_TTS_AUDIO');
        }
        return {
          audioBase64: generated,
          mimeType: part?.mimeType || 'audio/wav',
          model,
        };
      } catch (err) {
        lastError = err;
        const classified = classifyAiError(err);
        if (classified.isRateLimit) {
          const retrySec = extractRetryAfterSecondsFromError(err);
          markSlotCooldown(slotId, retrySec, 'tts_rate_limit');
          minCooldownRemainingSec = Math.min(minCooldownRemainingSec, retrySec);
        } else if (classified.isKeyError) {
          markSlotCooldown(slotId, 1800, 'invalid_key');
        } else if (err instanceof Error && err.message !== 'EMPTY_TTS_AUDIO') {
          markSlotCooldown(slotId, 20, 'tts_transient');
        }
      }
    }
  }

  // Fallback seamlessly to unlimited Cloud Neural TTS so exercises & reading never downgrade to robotic browser voice
  try {
    return await synthesizeGoogleCloudNeuralTts({
      text: params.text,
      dialect: params.dialect,
      language: params.language,
      slow: params.slow,
    });
  } catch (neuralErr) {
    lastError = neuralErr || lastError;
  }

  if (Number.isFinite(minCooldownRemainingSec)) {
    const quotaErr = new Error('All TTS models are currently in quota cooldown.') as Error & {
      status?: number;
      retryAfterSeconds?: number;
    };
    quotaErr.status = 429;
    quotaErr.retryAfterSeconds = minCooldownRemainingSec;
    throw quotaErr;
  }

  throw lastError || new Error('TTS_FAILED');
}

function getExtensionFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('ogg')) return 'ogg';
  return 'webm';
}

/**
 * Speech-to-Text rotation across:
 * 1. Gemini keys x ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']
 * 2. Groq Whisper (`whisper-large-v3-turbo`) when GROQ_API_KEY is configured
 */
export async function transcribeAudioWithRouter(params: {
  audioBase64: string;
  mimeType: string;
  instructionPrompt: string;
  languageHint?: 'en' | 'auto';
}): Promise<{ transcript: string; provider: string; model: string }> {
  const geminiKeys = getConfiguredGeminiKeys();
  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim();
  let lastError: unknown = new Error('NO_STT_ENGINE_AVAILABLE');

  for (const key of geminiKeys) {
    const keyFp = fingerprintSecret(key);
    for (const model of GEMINI_STT_MODELS) {
      const slotId = `stt:${keyFp}:${model}`;
      if (isSlotInCooldown(slotId)) continue;

      try {
        const ai = getGeminiClientForKey(key);
        const res = await withTimeout(
          ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: cleanMime,
                      data: params.audioBase64,
                    },
                  },
                  { text: params.instructionPrompt },
                ],
              },
            ] as never,
          }),
          18000,
          `stt:${model}`
        );

        const transcript = (res.text ?? '').trim();
        return { transcript, provider: 'gemini', model };
      } catch (err) {
        lastError = err;
        handleSlotError(slotId, err);
      }
    }
  }

  // Backup STT: Groq Whisper free tier when GROQ_API_KEY is configured
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey && !PLACEHOLDER_KEYS.has(groqKey)) {
    const slotId = 'stt:groq:whisper-large-v3-turbo';
    if (!isSlotInCooldown(slotId)) {
      try {
        const audioBuffer = Buffer.from(params.audioBase64, 'base64');
        const ext = getExtensionFromMime(cleanMime);
        const form = new FormData();
        form.append('file', new Blob([audioBuffer], { type: cleanMime }), `recording.${ext}`);
        form.append('model', 'whisper-large-v3-turbo');
        if (params.languageHint === 'en') {
          form.append('language', 'en');
        }

        const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${groqKey}`,
          },
          body: form,
          signal: AbortSignal.timeout(18000),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const err = new Error(`Groq Whisper HTTP ${res.status}: ${text.slice(0, 200)}`) as Error & {
            status?: number;
          };
          err.status = res.status;
          throw err;
        }

        const data = (await res.json()) as { text?: string };
        return {
          transcript: (data.text ?? '').trim(),
          provider: 'groq',
          model: 'whisper-large-v3-turbo',
        };
      } catch (err) {
        lastError = err;
        handleSlotError(slotId, err);
      }
    }
  }

  throw lastError;
}

/**
 * Returns non-sensitive operational snapshot (active engines + cooldown seconds only, zero secrets).
 */
export function getAiPoolStatus() {
  const now = Date.now();
  const geminiKeyCount = getConfiguredGeminiKeys().length;
  const compatProviders = getOpenAiCompatProviders().map((p) => p.id);

  const activeCooldowns: Array<{ slot: string; remainingSeconds: number; reason: string }> = [];
  for (const [slot, info] of engineCooldowns.entries()) {
    if (now < info.blockedUntilMs) {
      activeCooldowns.push({
        slot: slot.replace(/:[^:]+:/, ':key:'),
        remainingSeconds: Math.ceil((info.blockedUntilMs - now) / 1000),
        reason: info.reason,
      });
    } else {
      engineCooldowns.delete(slot);
    }
  }

  return {
    geminiKeyCount,
    externalProviders: compatProviders,
    activeCooldowns,
  };
}
