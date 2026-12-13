import {
  DailyChallengeData,
  DailyChallengeTask,
  DifficultyLevel,
  EnglishStory,
  ExtractedWordCandidate,
  PartOfSpeech,
  ReadingPassage,
  SentenceExerciseItem,
  StoryQuizQuestion,
  VocabWord,
} from '../types/vocab';
import { translateOfflineDictionary } from './offlineDictionary';

export type LocalAiSourceType = 'none' | 'browser-builtin' | 'local-server' | 'in-app-model';
export type LocalAiPriorityMode = 'fallback' | 'prefer-local';

export interface InAppModelPreset {
  id: string;
  labelAr: string;
  sizeLabel: string;
  descriptionAr: string;
  recommendedForAr: string;
}

export const IN_APP_LOCAL_MODEL_PRESETS: InAppModelPreset[] = [
  {
    id: 'onnx-community/SmolLM2-135M-Instruct-ONNX',
    labelAr: 'نموذج خفيف جداً للهاتف (SmolLM2 135M)',
    sizeLabel: '~115 MB',
    descriptionAr: 'أسرع تنزيل وتشغيل على الهاتف والحاسوب بدون إنترنت للتمارين والجمل.',
    recommendedForAr: 'موصى به للهواتف والاتصال المحدود',
  },
  {
    id: 'onnx-community/SmolLM2-360M-Instruct-ONNX',
    labelAr: 'نموذج متوازن للتمارين (SmolLM2 360M)',
    sizeLabel: '~260 MB',
    descriptionAr: 'دقة أعلى في صياغة الجمل الإنجليزية والقصص وتقييم التراكيب.',
    recommendedForAr: 'مناسب لأغلب الأجهزة',
  },
  {
    id: 'onnx-community/Qwen2.5-0.5B-Instruct',
    labelAr: 'نموذج ثنائي اللغة عربي/إنجليزي (Qwen 2.5 0.5B)',
    sizeLabel: '~460 MB',
    descriptionAr: 'يفهم التوجيهات العربية والإنجليزية بشكل أفضل في الترجمة والشرح.',
    recommendedForAr: 'مناسب للحاسوب والهواتف القوية',
  },
];

export interface DiscoveredLocalEngine {
  id: string;
  source: Exclude<LocalAiSourceType, 'none'>;
  label: string;
  endpoint?: string;
  serverKind?: 'ollama' | 'openai-compat';
  model: string;
  availableModels?: string[];
  statusNote?: string;
}

export interface LocalAiConfig {
  enabled: boolean;
  priorityMode: LocalAiPriorityMode;
  activeSource: LocalAiSourceType;
  activeLabel: string;
  localServerEndpoint?: string;
  localServerKind?: 'ollama' | 'openai-compat';
  localServerModel?: string;
  localServerAvailableModels?: string[];
  installedInAppModelId?: string;
  installedInAppDevice?: 'webgpu' | 'wasm';
  installedInAppAt?: number;
  customLocalPort?: string;
  lastScanAt?: number;
}

export interface LocalAiInstallProgress {
  stage: 'initializing' | 'downloading' | 'warming' | 'ready';
  progressPct: number;
  fileName?: string;
  loadedBytes?: number;
  totalBytes?: number;
  messageAr: string;
}

export interface LocalAiDiscoveryResult {
  foundEngines: DiscoveredLocalEngine[];
  linkedEngine: DiscoveredLocalEngine | null;
  corsHintNeeded: boolean;
  messageAr: string;
}

const LOCAL_AI_CONFIG_KEY = 'mufradat_local_ai_config_v1';
export const LOCAL_AI_CHANGED_EVENT = 'mufradat-local-ai-changed';

const DEFAULT_LOCAL_AI_CONFIG: LocalAiConfig = {
  enabled: true,
  priorityMode: 'fallback',
  activeSource: 'none',
  activeLabel: '',
};

const LOOPBACK_PROBES: Array<{
  url: string;
  kind: 'ollama' | 'openai-compat';
  label: string;
}> = [
  { url: 'http://127.0.0.1:11434', kind: 'ollama', label: 'Ollama (الجهاز المحلي)' },
  { url: 'http://localhost:11434', kind: 'ollama', label: 'Ollama (Localhost)' },
  { url: 'http://127.0.0.1:1234', kind: 'openai-compat', label: 'LM Studio (الجهاز المحلي)' },
  { url: 'http://localhost:1234', kind: 'openai-compat', label: 'LM Studio (Localhost)' },
  { url: 'http://127.0.0.1:1337', kind: 'openai-compat', label: 'Jan AI (الجهاز المحلي)' },
  { url: 'http://127.0.0.1:8080', kind: 'openai-compat', label: 'llama.cpp / LocalAI' },
  { url: 'http://127.0.0.1:3928', kind: 'openai-compat', label: 'Jan / Local AI Server' },
  { url: 'http://127.0.0.1:5001', kind: 'openai-compat', label: 'KoboldCpp / Local Server' },
];

// In-memory runtime cache for the in-app @huggingface/transformers generator
let cachedGeneratorKey: string | null = null;
let cachedGeneratorPromise: Promise<unknown> | null = null;
let activeInferenceQueue: Promise<unknown> = Promise.resolve();

export function normalizeSafeLoopbackUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getLocalAiConfig(): LocalAiConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_LOCAL_AI_CONFIG };
  try {
    const raw = window.localStorage.getItem(LOCAL_AI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_LOCAL_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LocalAiConfig>;
    return {
      ...DEFAULT_LOCAL_AI_CONFIG,
      ...parsed,
      enabled: parsed.enabled !== false,
      priorityMode: parsed.priorityMode === 'prefer-local' ? 'prefer-local' : 'fallback',
      activeSource:
        parsed.activeSource === 'browser-builtin' ||
        parsed.activeSource === 'local-server' ||
        parsed.activeSource === 'in-app-model'
          ? parsed.activeSource
          : 'none',
    };
  } catch {
    return { ...DEFAULT_LOCAL_AI_CONFIG };
  }
}

export function saveLocalAiConfig(patch: Partial<LocalAiConfig>): LocalAiConfig {
  const current = getLocalAiConfig();
  const next: LocalAiConfig = {
    ...current,
    ...patch,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_AI_CONFIG_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(LOCAL_AI_CHANGED_EVENT, { detail: next }));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function hasReadyLocalAi(): boolean {
  const cfg = getLocalAiConfig();
  if (!cfg.enabled) return false;
  if (cfg.activeSource === 'local-server' && Boolean(cfg.localServerEndpoint)) return true;
  if (cfg.activeSource === 'in-app-model' && Boolean(cfg.installedInAppModelId)) return true;
  if (cfg.activeSource === 'browser-builtin') return true;
  return Boolean(cfg.localServerEndpoint || cfg.installedInAppModelId);
}

export function shouldPreferLocalAiFirst(): boolean {
  const cfg = getLocalAiConfig();
  if (!hasReadyLocalAi()) return false;
  if (cfg.priorityMode === 'prefer-local') return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return false;
}

function rankPreferredLocalModelName(models: string[]): string {
  if (models.length === 0) return '';
  const priorityPatterns = [
    /qwen2\.5|qwen3|qwen/i,
    /llama3\.2|llama-3\.2|llama3\.1|llama/i,
    /gemma3|gemma2|gemma/i,
    /phi-?4|phi-?3/i,
    /mistral/i,
    /smollm/i,
  ];
  for (const re of priorityPatterns) {
    const hit = models.find((m) => re.test(m));
    if (hit) return hit;
  }
  return models[0];
}

interface BrowserLanguageModelStatic {
  availability?: () => Promise<string>;
  capabilities?: () => Promise<{ available?: string }>;
  create?: (opts?: {
    systemPrompt?: string;
  }) => Promise<{
    prompt: (input: string) => Promise<string>;
    destroy?: () => void;
  }>;
}

function getBrowserBuiltInLanguageModelApi(): BrowserLanguageModelStatic | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as unknown as {
    LanguageModel?: BrowserLanguageModelStatic;
    ai?: { languageModel?: BrowserLanguageModelStatic };
  };
  if (g.LanguageModel && typeof g.LanguageModel.create === 'function') {
    return g.LanguageModel;
  }
  if (g.ai?.languageModel && typeof g.ai.languageModel.create === 'function') {
    return g.ai.languageModel;
  }
  return null;
}

async function probeBrowserBuiltInAi(): Promise<DiscoveredLocalEngine | null> {
  const api = getBrowserBuiltInLanguageModelApi();
  if (!api) return null;
  try {
    let state = 'no';
    if (typeof api.availability === 'function') {
      state = String(await api.availability());
    } else if (typeof api.capabilities === 'function') {
      const caps = await api.capabilities();
      state = String(caps?.available || 'no');
    }
    if (state === 'available' || state === 'readily') {
      return {
        id: 'browser-builtin',
        source: 'browser-builtin',
        label: 'ذكاء المتصفح والجهاز المدمج (On-Device AI)',
        model: 'gemini-nano-device',
        statusNote: 'جاهز ويعمل بدون إنترنت',
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function probeLocalServerEndpoint(probe: {
  url: string;
  kind: 'ollama' | 'openai-compat';
  label: string;
}): Promise<{ engine: DiscoveredLocalEngine | null; sawCorsOrRefused: boolean }> {
  const safeBase = normalizeSafeLoopbackUrl(probe.url);
  if (!safeBase) return { engine: null, sawCorsOrRefused: false };

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1450);

  try {
    if (probe.kind === 'ollama') {
      const res = await fetch(`${safeBase}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          models?: Array<{ name?: string; model?: string }>;
        };
        const names = (data.models ?? [])
          .map((m) => String(m.name || m.model || '').trim())
          .filter(Boolean);
        if (names.length > 0) {
          const picked = rankPreferredLocalModelName(names);
          return {
            engine: {
              id: `ollama:${safeBase}`,
              source: 'local-server',
              label: `${probe.label} — ${picked}`,
              endpoint: safeBase,
              serverKind: 'ollama',
              model: picked,
              availableModels: names,
            },
            sawCorsOrRefused: false,
          };
        }
      }
    }

    // OpenAI-compatible /v1/models check (also works for Ollama v1 & LM Studio / Jan / llama.cpp)
    const v1Res = await fetch(`${safeBase}/v1/models`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (v1Res.ok) {
      const v1Data = (await v1Res.json().catch(() => ({}))) as {
        data?: Array<{ id?: string }>;
      };
      const ids = (v1Data.data ?? [])
        .map((m) => String(m.id || '').trim())
        .filter(Boolean);
      if (ids.length > 0) {
        const picked = rankPreferredLocalModelName(ids);
        return {
          engine: {
            id: `openai:${safeBase}`,
            source: 'local-server',
            label: `${probe.label} — ${picked}`,
            endpoint: safeBase,
            serverKind: 'openai-compat',
            model: picked,
            availableModels: ids,
          },
          sawCorsOrRefused: false,
        };
      }
    }

    return { engine: null, sawCorsOrRefused: false };
  } catch (err) {
    // TypeError in fetch on localhost when CORS blocks response vs connection refused
    const msg = err instanceof Error ? err.message : '';
    const maybeCors = /failed to fetch|cors|networkerror/i.test(msg);
    return { engine: null, sawCorsOrRefused: maybeCors };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function detectWebGpuSupport(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as unknown as {
    gpu?: { requestAdapter?: () => Promise<unknown | null> };
  };
  if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function') return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export async function getInAppCachedModelInfo(): Promise<{
  hasCache: boolean;
  cacheFilesCount: number;
}> {
  if (typeof caches === 'undefined') return { hasCache: false, cacheFilesCount: 0 };
  try {
    const keys = await caches.keys();
    const transformersCacheName = keys.find((k) => k.includes('transformers-cache'));
    if (!transformersCacheName) return { hasCache: false, cacheFilesCount: 0 };
    const cache = await caches.open(transformersCacheName);
    const matched = await cache.keys();
    return {
      hasCache: matched.length > 0,
      cacheFilesCount: matched.length,
    };
  } catch {
    return { hasCache: false, cacheFilesCount: 0 };
  }
}

/**
 * Automatically searches the phone/computer for any local AI:
 * 1. Local AI apps on device/PC (Ollama, LM Studio, Jan, llama.cpp, or custom localhost port)
 * 2. Browser Built-in On-Device AI (Chrome/Edge LanguageModel / Gemini Nano)
 * 3. Pre-downloaded In-App lightweight ONNX model
 * Automatically links the best detected engine cleanly.
 */
export async function autoDiscoverAndLinkLocalAi(options?: {
  customPortOrUrl?: string;
  silent?: boolean;
}): Promise<LocalAiDiscoveryResult> {
  const cfg = getLocalAiConfig();
  const probes = [...LOOPBACK_PROBES];

  const customRaw = (options?.customPortOrUrl ?? cfg.customLocalPort ?? '').trim();
  if (customRaw) {
    const normalizedCustom = /^\d{2,5}$/.test(customRaw)
      ? `http://127.0.0.1:${customRaw}`
      : normalizeSafeLoopbackUrl(customRaw);
    if (normalizedCustom && !probes.some((p) => p.url === normalizedCustom)) {
      probes.unshift({
        url: normalizedCustom,
        kind: 'openai-compat',
        label: 'خادم ذكاء محلي مخصص',
      });
      probes.unshift({
        url: normalizedCustom,
        kind: 'ollama',
        label: 'خادم Ollama مخصص',
      });
    }
  }

  const [browserEngine, serverProbeResults, cacheInfo] = await Promise.all([
    probeBrowserBuiltInAi(),
    Promise.all(probes.map((p) => probeLocalServerEndpoint(p))),
    getInAppCachedModelInfo(),
  ]);

  const foundEngines: DiscoveredLocalEngine[] = [];
  const seenUrls = new Set<string>();
  let sawCors = false;

  for (const res of serverProbeResults) {
    if (res.sawCorsOrRefused) sawCors = true;
    if (res.engine && res.engine.endpoint && !seenUrls.has(res.engine.endpoint)) {
      seenUrls.add(res.engine.endpoint);
      foundEngines.push(res.engine);
    }
  }

  if (browserEngine) {
    foundEngines.push(browserEngine);
  }

  if (cfg.installedInAppModelId && (cacheInfo.hasCache || cfg.installedInAppAt)) {
    const preset = IN_APP_LOCAL_MODEL_PRESETS.find((p) => p.id === cfg.installedInAppModelId);
    foundEngines.push({
      id: `in-app:${cfg.installedInAppModelId}`,
      source: 'in-app-model',
      label: preset ? `${preset.labelAr} (مثبت بالتطبيق)` : `${cfg.installedInAppModelId} (مثبت بالتطبيق)`,
      model: cfg.installedInAppModelId,
    });
  }

  // Pick the highest-capability local engine automatically
  const bestEngine =
    foundEngines.find((e) => e.source === 'local-server') ||
    foundEngines.find((e) => e.source === 'browser-builtin') ||
    foundEngines.find((e) => e.source === 'in-app-model') ||
    null;

  if (bestEngine) {
    const patch: Partial<LocalAiConfig> = {
      enabled: true,
      activeSource: bestEngine.source,
      activeLabel: bestEngine.label,
      lastScanAt: Date.now(),
    };
    if (bestEngine.source === 'local-server') {
      patch.localServerEndpoint = bestEngine.endpoint;
      patch.localServerKind = bestEngine.serverKind;
      patch.localServerModel = bestEngine.model;
      patch.localServerAvailableModels = bestEngine.availableModels;
    }
    saveLocalAiConfig(patch);

    return {
      foundEngines,
      linkedEngine: bestEngine,
      corsHintNeeded: false,
      messageAr: `تم العثور على الذكاء المحلي وربطه تلقائياً: ${bestEngine.label}`,
    };
  }

  // Only update lastScanAt if silent and keep any existing installed config intact
  if (!options?.silent) {
    saveLocalAiConfig({ lastScanAt: Date.now() });
  }

  return {
    foundEngines: [],
    linkedEngine: null,
    corsHintNeeded: sawCors,
    messageAr:
      'لم يُعثر على تطبيق ذكاء محلي شغّال على الجهاز حالياً. يمكنك الضغط على «تنزيل ذكاء خفيف محلي وتثبيته بالتطبيق» ليُثبت ويعمل معك بدون إنترنت فوراً.',
  };
}

/**
 * Downloads a quantized lightweight ONNX LLM directly into the browser/app cache
 * (@huggingface/transformers + Cache API) and activates it automatically for offline use.
 */
export async function downloadAndInstallLocalModel(
  modelId: string = IN_APP_LOCAL_MODEL_PRESETS[0].id,
  onProgress?: (progress: LocalAiInstallProgress) => void
): Promise<LocalAiConfig> {
  onProgress?.({
    stage: 'initializing',
    progressPct: 3,
    messageAr: 'جارٍ تجهيز محرك الذكاء المحلي وفحص قدرات الجهاز...',
  });

  const transformers = await import('@huggingface/transformers');
  transformers.env.allowLocalModels = false;
  transformers.env.useBrowserCache = true;

  const supportsWebGpu = await detectWebGpuSupport();
  const preferredDevice: 'webgpu' | 'wasm' = supportsWebGpu ? 'webgpu' : 'wasm';
  const isQwen = /qwen/i.test(modelId);
  const preferredDtype = preferredDevice === 'webgpu' ? 'q4f16' : isQwen ? 'q4' : 'int8';

  const handleTransformerProgress = (info: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  }) => {
    const rawPct =
      typeof info.progress === 'number' && Number.isFinite(info.progress)
        ? Math.max(5, Math.min(96, Math.round(info.progress)))
        : undefined;
    if (info.status === 'progress' || info.status === 'download' || info.status === 'initiate') {
      onProgress?.({
        stage: 'downloading',
        progressPct: rawPct ?? 12,
        fileName: info.file,
        loadedBytes: info.loaded,
        totalBytes: info.total,
        messageAr: info.file
          ? `جارٍ تنزيل ملفات الذكاء المحلي (${rawPct ?? 0}%): ${info.file.split('/').pop()}`
          : `جارٍ تنزيل النموذج المحلي وتثبيته بالتطبيق (${rawPct ?? 0}%)...`,
      });
    } else if (info.status === 'ready') {
      onProgress?.({
        stage: 'warming',
        progressPct: 97,
        messageAr: 'اكتمل التنزيل! جارٍ تثبيت النموذج وتجربة التشغيل المحلي...',
      });
    }
  };

  let activeDevice: 'webgpu' | 'wasm' = preferredDevice;
  let generator: unknown;

  try {
    generator = await transformers.pipeline('text-generation', modelId, {
      device: preferredDevice,
      dtype: preferredDtype,
      progress_callback: handleTransformerProgress as never,
    });
  } catch (err) {
    // Graceful fallback to universal WASM CPU backend if WebGPU initialization fails on device
    if (preferredDevice === 'webgpu') {
      activeDevice = 'wasm';
      onProgress?.({
        stage: 'downloading',
        progressPct: 10,
        messageAr: 'جارٍ التثبيت عبر المعالج العام (WASM) للتوافق الكامل مع جهازك...',
      });
      generator = await transformers.pipeline('text-generation', modelId, {
        device: 'wasm',
        dtype: isQwen ? 'q4' : 'int8',
        progress_callback: handleTransformerProgress as never,
      });
    } else {
      throw err;
    }
  }

  cachedGeneratorKey = `${modelId}::${activeDevice}`;
  cachedGeneratorPromise = Promise.resolve(generator);

  // Quick warm-up verification to ensure tokenizer + inference session work cleanly offline
  onProgress?.({
    stage: 'warming',
    progressPct: 98,
    messageAr: 'جارٍ التحقق النهائي من جاهزية الذكاء المحلي...',
  });

  try {
    const runFn = generator as (
      messages: Array<{ role: string; content: string }>,
      opts: Record<string, unknown>
    ) => Promise<unknown>;
    await runFn(
      [{ role: 'user', content: 'Say OK.' }],
      { max_new_tokens: 6, do_sample: false }
    );
  } catch {
    // Even if warm-up hits minor edge formatting, pipeline is cached & ready
  }

  const preset = IN_APP_LOCAL_MODEL_PRESETS.find((p) => p.id === modelId);
  const label = preset
    ? `${preset.labelAr} (${activeDevice === 'webgpu' ? 'GPU' : 'CPU'})`
    : `${modelId} (${activeDevice})`;

  const saved = saveLocalAiConfig({
    enabled: true,
    activeSource: 'in-app-model',
    activeLabel: label,
    installedInAppModelId: modelId,
    installedInAppDevice: activeDevice,
    installedInAppAt: Date.now(),
  });

  onProgress?.({
    stage: 'ready',
    progressPct: 100,
    messageAr: `تم تنزيل وتثبيت الذكاء المحلي (${preset?.sizeLabel || ''}) داخل التطبيق بنجاح ويعمل الآن بدون إنترنت!`,
  });

  return saved;
}

export async function uninstallInAppLocalModel(): Promise<LocalAiConfig> {
  cachedGeneratorKey = null;
  cachedGeneratorPromise = null;

  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.includes('transformers-cache'))
          .map((k) => caches.delete(k))
      );
    } catch {
      // ignore cache cleanup errors
    }
  }

  const cfg = getLocalAiConfig();
  if (cfg.activeSource === 'in-app-model') {
    const fallbackServer = cfg.localServerEndpoint
      ? {
          activeSource: 'local-server' as const,
          activeLabel: `${cfg.localServerKind === 'ollama' ? 'Ollama' : 'Local AI'} — ${cfg.localServerModel || ''}`,
        }
      : {
          activeSource: 'none' as const,
          activeLabel: '',
        };
    return saveLocalAiConfig({
      installedInAppModelId: undefined,
      installedInAppDevice: undefined,
      installedInAppAt: undefined,
      ...fallbackServer,
    });
  }

  return saveLocalAiConfig({
    installedInAppModelId: undefined,
    installedInAppDevice: undefined,
    installedInAppAt: undefined,
  });
}

async function getOrLoadInAppGenerator(modelId: string, preferredDevice: 'webgpu' | 'wasm') {
  const cacheKey = `${modelId}::${preferredDevice}`;
  if (cachedGeneratorKey === cacheKey && cachedGeneratorPromise) {
    return cachedGeneratorPromise;
  }

  const loadPromise = (async () => {
    const transformers = await import('@huggingface/transformers');
    transformers.env.allowLocalModels = false;
    transformers.env.useBrowserCache = true;
    const isQwen = /qwen/i.test(modelId);
    const dtype = preferredDevice === 'webgpu' ? 'q4f16' : isQwen ? 'q4' : 'int8';
    try {
      return await transformers.pipeline('text-generation', modelId, {
        device: preferredDevice,
        dtype,
      });
    } catch {
      return await transformers.pipeline('text-generation', modelId, {
        device: 'wasm',
        dtype: isQwen ? 'q4' : 'int8',
      });
    }
  })();

  cachedGeneratorKey = cacheKey;
  cachedGeneratorPromise = loadPromise;
  try {
    return await loadPromise;
  } catch (err) {
    cachedGeneratorKey = null;
    cachedGeneratorPromise = null;
    throw err;
  }
}

async function runWithLocalServer(params: {
  endpoint: string;
  kind: 'ollama' | 'openai-compat';
  model: string;
  systemInstruction?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const safeBase = normalizeSafeLoopbackUrl(params.endpoint);
  if (!safeBase) throw new Error('Invalid local AI endpoint.');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), params.timeoutMs ?? 25000);

  try {
    const msgList: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
    if (params.systemInstruction) {
      msgList.push({ role: 'system', content: params.systemInstruction });
    }
    for (const m of params.messages) {
      msgList.push(m);
    }

    if (params.kind === 'ollama') {
      const body: Record<string, unknown> = {
        model: params.model,
        messages: msgList,
        stream: false,
        options: { temperature: 0.4 },
      };
      if (params.jsonMode) {
        body.format = 'json';
      }
      const res = await fetch(`${safeBase}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as { message?: { content?: string } };
        const text = (data.message?.content ?? '').trim();
        if (text) return text;
      }
    }

    // OpenAI-compatible chat/completions
    const openAiBody: Record<string, unknown> = {
      model: params.model,
      messages: msgList,
      temperature: 0.4,
      max_tokens: 900,
    };
    const res = await fetch(`${safeBase}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(openAiBody),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Local server HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = (data.choices?.[0]?.message?.content ?? '').trim();
    if (!content) throw new Error('Empty local server response.');
    return content;
  } finally {
    window.clearTimeout(timer);
  }
}

async function runWithBrowserBuiltInAi(params: {
  systemInstruction?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<string> {
  const api = getBrowserBuiltInLanguageModelApi();
  if (!api?.create) throw new Error('Browser built-in AI unavailable.');
  const session = await api.create(
    params.systemInstruction ? { systemPrompt: params.systemInstruction } : undefined
  );
  try {
    const promptStr = params.messages
      .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
      .join('\n');
    const out = await session.prompt(promptStr);
    const cleaned = String(out ?? '').trim();
    if (!cleaned) throw new Error('Empty browser built-in AI response.');
    return cleaned;
  } finally {
    session.destroy?.();
  }
}

async function runWithInAppModel(params: {
  modelId: string;
  device: 'webgpu' | 'wasm';
  systemInstruction?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxNewTokens?: number;
}): Promise<string> {
  // Serialize ONNX WebGPU/WASM inference cleanly to avoid concurrent session contention
  const runTask = async (): Promise<string> => {
    const generator = (await getOrLoadInAppGenerator(params.modelId, params.device)) as (
      input: Array<{ role: string; content: string }>,
      options: Record<string, unknown>
    ) => Promise<
      Array<{
        generated_text?: Array<{ role?: string; content?: string }> | string;
      }>
    >;

    const chatMessages: Array<{ role: string; content: string }> = [];
    if (params.systemInstruction) {
      chatMessages.push({ role: 'system', content: params.systemInstruction });
    }
    for (const m of params.messages) {
      chatMessages.push({ role: m.role, content: m.content });
    }

    const outputs = await generator(chatMessages, {
      max_new_tokens: params.maxNewTokens ?? 320,
      do_sample: false,
      temperature: 0.25,
      return_full_text: false,
    });

    const first = outputs?.[0]?.generated_text;
    if (typeof first === 'string') {
      return first.trim();
    }
    if (Array.isArray(first)) {
      const last = first[first.length - 1];
      return String(last?.content ?? '').trim();
    }
    return '';
  };

  const queued = activeInferenceQueue.then(runTask, runTask);
  activeInferenceQueue = queued.catch(() => undefined);
  const result = await queued;
  if (!result) throw new Error('Empty response from in-app local model.');
  return result;
}

/**
 * Generates text using the linked local AI engine, automatically trying backup local engines if configured.
 */
export async function generateWithLocalAi(params: {
  systemInstruction?: string;
  prompt?: string;
  messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
  jsonMode?: boolean;
  maxNewTokens?: number;
  timeoutMs?: number;
}): Promise<{ text: string; sourceLabel: string }> {
  const cfg = getLocalAiConfig();
  if (!cfg.enabled) {
    throw new Error('الذكاء المحلي معطّل في الضبط.');
  }

  const messages: Array<{ role: 'user' | 'assistant'; content: string }> =
    params.messages && params.messages.length > 0
      ? params.messages
      : [{ role: 'user', content: params.prompt || '' }];

  const order: LocalAiSourceType[] = [];
  if (cfg.activeSource !== 'none') order.push(cfg.activeSource);
  for (const cand of ['local-server', 'browser-builtin', 'in-app-model'] as const) {
    if (!order.includes(cand)) order.push(cand);
  }

  let lastError: unknown = new Error('لا يوجد محرك ذكاء محلي متصل.');

  for (const source of order) {
    if (source === 'local-server' && cfg.localServerEndpoint && cfg.localServerModel) {
      try {
        const text = await runWithLocalServer({
          endpoint: cfg.localServerEndpoint,
          kind: cfg.localServerKind || 'openai-compat',
          model: cfg.localServerModel,
          systemInstruction: params.systemInstruction,
          messages,
          jsonMode: params.jsonMode,
          timeoutMs: params.timeoutMs,
        });
        return {
          text,
          sourceLabel: cfg.activeLabel || `ذكاء محلي (${cfg.localServerModel})`,
        };
      } catch (err) {
        lastError = err;
      }
    } else if (source === 'browser-builtin') {
      const api = getBrowserBuiltInLanguageModelApi();
      if (api) {
        try {
          const text = await runWithBrowserBuiltInAi({
            systemInstruction: params.systemInstruction,
            messages,
          });
          return {
            text,
            sourceLabel: 'ذكاء المتصفح المدمج',
          };
        } catch (err) {
          lastError = err;
        }
      }
    } else if (source === 'in-app-model' && cfg.installedInAppModelId) {
      try {
        const text = await runWithInAppModel({
          modelId: cfg.installedInAppModelId,
          device: cfg.installedInAppDevice || 'wasm',
          systemInstruction: params.systemInstruction,
          messages,
          maxNewTokens: params.maxNewTokens,
        });
        return {
          text,
          sourceLabel: cfg.activeLabel || 'الذكاء الخفيف المثبت بالتطبيق',
        };
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw lastError;
}

function parseJsonFromLocalOutput<T>(raw: string): T | null {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    if (firstObj >= 0 && lastObj > firstObj) {
      try {
        return JSON.parse(cleaned.slice(firstObj, lastObj + 1)) as T;
      } catch {
        // continue
      }
    }
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');
    if (firstArr >= 0 && lastArr > firstArr) {
      try {
        return JSON.parse(cleaned.slice(firstArr, lastArr + 1)) as T;
      } catch {
        // continue
      }
    }
    return null;
  }
}

/* ============================================================================
 * Exercise & Learning Workflows Powered by Local AI (with reliable fallbacks)
 * ========================================================================== */

export async function generateSentenceExercisesWithLocalAi(
  words: Array<{ word: string; arabicMeaning: string; exampleEn?: string; exampleAr?: string }>
): Promise<{ exercises: SentenceExerciseItem[]; sourceLabel: string }> {
  const sample = words.slice(0, 6);
  const prompt = `Create ${sample.length} short natural English sentences (6 to 10 words each), one for each vocabulary word below, and translate each sentence to Arabic.
Return ONLY valid JSON: {"exercises":[{"targetWord":"...","sentenceEn":"...","sentenceAr":"..."}]}
Words:
${sample.map((w) => `- ${w.word} (${w.arabicMeaning})`).join('\n')}`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction: 'You are an English teacher for Arabic learners. Return strictly valid JSON.',
    prompt,
    jsonMode: true,
    maxNewTokens: 420,
    timeoutMs: 22000,
  });

  const parsed = parseJsonFromLocalOutput<{
    exercises?: Array<{
      targetWord?: string;
      sentenceEn?: string;
      sentenceAr?: string;
    }>;
  }>(text);

  const valid: SentenceExerciseItem[] = [];
  for (const item of parsed?.exercises ?? []) {
    const sentenceEn = String(item.sentenceEn ?? '').trim();
    const focusWord = String(item.targetWord ?? '').trim();
    if (!sentenceEn || sentenceEn.split(/\s+/).length < 3) continue;
    const tokens = sentenceEn.split(/\s+/).filter(Boolean);
    valid.push({
      id: `local-sent-${Date.now()}-${valid.length}`,
      focusWord: focusWord || sample[valid.length]?.word || tokens[0],
      sentenceEn,
      sentenceAr:
        String(item.sentenceAr ?? '').trim() ||
        `جملة تحتوي على (${focusWord || sample[valid.length]?.arabicMeaning || ''}).`,
      tokens,
    });
  }

  if (valid.length > 0) {
    return { exercises: valid, sourceLabel };
  }

  // If tiny local model responded with plain sentences instead of JSON, synthesize from existing examples cleanly
  const fallbackFromWords: SentenceExerciseItem[] = sample.map((w, idx) => {
    const sentenceEn =
      w.exampleEn && w.exampleEn.trim().split(/\s+/).length >= 3
        ? w.exampleEn.trim()
        : `I use the word ${w.word} in daily English.`;
    return {
      id: `local-sent-fallback-${Date.now()}-${idx}`,
      focusWord: w.word,
      sentenceEn,
      sentenceAr: w.exampleAr?.trim() || `أستخدم كلمة «${w.arabicMeaning}» في الإنجليزية اليومية.`,
      tokens: sentenceEn.split(/\s+/).filter(Boolean),
    };
  });

  return { exercises: fallbackFromWords, sourceLabel };
}

export interface LocalSentenceEvaluation {
  isValid: boolean;
  score: number;
  usedWords: string[];
  missingWords: string[];
  grammarIssuesAr: string;
  naturalAmericanSentence: string;
  naturalAmericanAr: string;
  tipAr: string;
  sourceLabel?: string;
}

export async function evaluateUserSentenceWithLocalAi(params: {
  userSentence: string;
  targetWords: Array<{ word: string; arabicMeaning: string; partOfSpeech: string }>;
}): Promise<LocalSentenceEvaluation> {
  const lower = params.userSentence.toLowerCase();
  const usedWords: string[] = [];
  const missingWords: string[] = [];

  for (const tw of params.targetWords) {
    const token = tw.word.trim().toLowerCase();
    const stem = token.slice(0, Math.max(3, token.length - 1));
    if (lower.includes(token) || (stem.length >= 3 && lower.includes(stem))) {
      usedWords.push(tw.word);
    } else {
      missingWords.push(tw.word);
    }
  }

  const prompt = `Evaluate this English learner's sentence using the target words (${params.targetWords.map((w) => w.word).join(', ')}).
User sentence: "${params.userSentence}"
Return ONLY valid JSON:
{"isValid":true,"score":85,"grammarIssuesAr":"ملاحظة قصيرة بالعربية","naturalAmericanSentence":"Improved natural American sentence","naturalAmericanAr":"الترجمة العربية","tipAr":"نصيحة قصيرة بالعربية"}`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction: 'You are a supportive English grammar coach for Arabic speakers. Return JSON only.',
    prompt,
    jsonMode: true,
    maxNewTokens: 280,
    timeoutMs: 18000,
  });

  const parsed = parseJsonFromLocalOutput<{
    isValid?: boolean;
    score?: number;
    grammarIssuesAr?: string;
    naturalAmericanSentence?: string;
    naturalAmericanAr?: string;
    tipAr?: string;
  }>(text);

  const allUsed = missingWords.length === 0;
  const wordCount = params.userSentence.trim().split(/\s+/).length;
  const baseScore = allUsed && wordCount >= 4 ? 85 : allUsed ? 72 : 55;

  return {
    isValid: parsed?.isValid !== undefined ? Boolean(parsed.isValid) && allUsed : allUsed && wordCount >= 3,
    score:
      typeof parsed?.score === 'number' && Number.isFinite(parsed.score)
        ? Math.max(0, Math.min(100, Math.round(parsed.score)))
        : baseScore,
    usedWords,
    missingWords,
    grammarIssuesAr:
      parsed?.grammarIssuesAr?.trim() ||
      (missingWords.length > 0
        ? `تأكد من تضمين الكلمات المطلوبة: ${missingWords.join('، ')}`
        : 'تم استخدام الكلمات المطلوبة في جملة مفهومة.'),
    naturalAmericanSentence:
      parsed?.naturalAmericanSentence?.trim() || params.userSentence.trim(),
    naturalAmericanAr:
      parsed?.naturalAmericanAr?.trim() || 'جملة تطبيقية باستخدام المفردات المستهدفة.',
    tipAr:
      parsed?.tipAr?.trim() ||
      'تم التقييم عبر الذكاء المحلي: حافظ على وضوح الفاعل والفعل وزمن الجملة.',
    sourceLabel,
  };
}

export async function generateTutorReplyWithLocalAi(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  chatMode: 'conversation' | 'teacher';
  dialect: 'us' | 'uk';
  scenario?: string;
  userWords?: Array<{ word: string; arabicMeaning: string }>;
  weakWords?: Array<{ word: string; arabicMeaning: string }>;
}): Promise<{ reply: string; sourceLabel: string }> {
  const wordHint = (params.userWords ?? [])
    .slice(0, 6)
    .map((w) => `${w.word} (${w.arabicMeaning})`)
    .join(', ');

  const systemInstruction =
    params.chatMode === 'teacher'
      ? `You are a friendly English tutor for an Arabic-speaking student (${params.dialect === 'uk' ? 'British' : 'American'} English). Keep replies concise (2-4 sentences), clear, encouraging, and include short Arabic guidance when helpful.${wordHint ? ` Vocabulary to weave in: ${wordHint}.` : ''}`
      : `You are an English conversation partner (${params.dialect === 'uk' ? 'British' : 'American'} English)${params.scenario ? ` in a "${params.scenario}" scenario` : ''}. Reply naturally in 2-3 clear sentences and ask one follow-up question.`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction,
    messages: params.messages.slice(-8).map((m) => ({
      role: m.role === 'model' ? 'assistant' : 'user',
      content: m.text,
    })),
    maxNewTokens: 220,
    timeoutMs: 22000,
  });

  return { reply: text, sourceLabel };
}

export async function generateDailyChallengeWithLocalAi(params: {
  source: 'user-words' | 'user_words' | 'topic';
  topic: string;
  level: string;
  dateKey: string;
  userWords: Array<{ word: string; arabicMeaning: string }>;
}): Promise<DailyChallengeData> {
  const seedWords =
    params.userWords.length >= 4
      ? params.userWords.slice(0, 6)
      : [
          { word: 'focus', arabicMeaning: 'يركّز' },
          { word: 'improve', arabicMeaning: 'يحسّن' },
          { word: 'practice', arabicMeaning: 'يتدرّب' },
          { word: 'fluent', arabicMeaning: 'طليق اللسان' },
          { word: 'habit', arabicMeaning: 'عادة' },
        ];

  const defaultNewWords: ExtractedWordCandidate[] = seedWords.slice(0, 4).map((item) => ({
    word: item.word,
    arabicMeaning: item.arabicMeaning,
    partOfSpeech: 'other',
    phonetic: `/${item.word.toLowerCase()}/`,
    exampleEn: `I practice using ${item.word} every day.`,
    exampleAr: `أتدرّب على استخدام «${item.arabicMeaning}» كل يوم.`,
    level: 'intermediate',
  }));

  const prompt = `Generate a short 4-task English challenge in JSON for an Arabic learner about "${params.topic}" (${params.level}) using words: ${seedWords.map((w) => `${w.word}=${w.arabicMeaning}`).join(', ')}.
Return ONLY valid JSON:
{"titleAr":"تحدي الذكاء المحلي اليومي","themeLabelAr":"${params.topic}","tasks":[{"id":"t1","type":"choice","promptAr":"اختر المعنى الصحيح لكلمة ${seedWords[0].word}","promptEn":"${seedWords[0].word}","options":["${seedWords[0].arabicMeaning}","اختيار آخر","معنى مختلف","كلمة أخرى"],"correctAnswer":"${seedWords[0].arabicMeaning}","tipAr":"${seedWords[0].word} تعني ${seedWords[0].arabicMeaning}"}]}`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction: 'Return strictly valid JSON only.',
    prompt,
    jsonMode: true,
    maxNewTokens: 520,
    timeoutMs: 25000,
  });

  const parsed = parseJsonFromLocalOutput<{
    titleAr?: string;
    themeLabelAr?: string;
    tasks?: Array<{
      id?: string;
      type?: string;
      promptAr?: string;
      promptEn?: string;
      questionEn?: string;
      options?: string[];
      correctAnswer?: string;
      tipAr?: string;
      explanationAr?: string;
    }>;
  }>(text);

  const validTasks = (parsed?.tasks ?? []).filter(
    (t) => t.promptAr && (t.promptEn || t.questionEn) && t.correctAnswer
  );

  if (validTasks.length >= 2) {
    const mappedTasks: DailyChallengeTask[] = validTasks.slice(0, 5).map((t, i) => {
      const normalizedType: DailyChallengeTask['type'] =
        t.type === 'fill_blank' || t.type === 'fill-blank'
          ? 'fill_blank'
          : t.type === 'speak' || t.type === 'speak-sentence'
            ? 'speak'
            : 'choice';
      return {
        id: t.id || `local-${i + 1}`,
        type: normalizedType,
        promptAr: String(t.promptAr),
        promptEn: String(t.promptEn || t.questionEn || ''),
        options:
          normalizedType === 'speak'
            ? undefined
            : Array.isArray(t.options) && t.options.length >= 2
              ? t.options.map(String)
              : [String(t.correctAnswer), 'اختيار آخر', 'معنى مختلف', 'إجابة بديلة'],
        correctAnswer: String(t.correctAnswer),
        tipAr: String(t.tipAr || t.explanationAr || 'إجابة صحيحة تعزز حفظك للمفردة.'),
      };
    });
    return {
      dateKey: params.dateKey,
      titleAr: parsed?.titleAr || `تحدي ${params.topic} (ذكاء محلي)`,
      themeLabelAr: parsed?.themeLabelAr || `ذكاء محلي • ${sourceLabel}`,
      tasks: mappedTasks,
      newWords: defaultNewWords,
    };
  }

  // Deterministic smart local challenge assembled from user/local words if tiny model didn't emit full JSON
  const distractorPool = ['يتأخر', 'ينسى', 'مكان بعيد', 'مشكلة قديمة', 'سريع جداً', 'مبنى كبير'];
  const fallbackTasks: DailyChallengeTask[] = seedWords.slice(0, 4).map((item, idx) => {
    const otherMeanings = seedWords
      .filter((w) => w.word !== item.word)
      .map((w) => w.arabicMeaning);
    const distractors = [...otherMeanings, ...distractorPool].slice(0, 3);
    const options = [item.arabicMeaning, ...distractors].sort(() => Math.random() - 0.5);
    return {
      id: `local-task-${idx + 1}`,
      type: idx === 3 ? 'speak' : 'choice',
      promptAr:
        idx === 3
          ? `انطق الجملة التالية بصوت واضح واستخدم كلمة «${item.word}»:`
          : `ما المعنى العربي الصحيح للكلمة الإنجليزية «${item.word}»؟`,
      promptEn: idx === 3 ? `I practice using ${item.word} every day.` : item.word,
      options: idx === 3 ? undefined : options,
      correctAnswer:
        idx === 3 ? `I practice using ${item.word} every day.` : item.arabicMeaning,
      tipAr: `الكلمة «${item.word}» تعني «${item.arabicMeaning}».`,
    };
  });

  return {
    dateKey: params.dateKey,
    titleAr: `تحدي ${params.topic} (${sourceLabel})`,
    themeLabelAr: `تمارين تفاعلية محلية • ${sourceLabel}`,
    tasks: fallbackTasks,
    newWords: defaultNewWords,
  };
}

export async function generateStoryWithLocalAi(params: {
  topic: string;
  genre: string;
  level: DifficultyLevel;
}): Promise<EnglishStory> {
  const levelLabel =
    params.level === 'beginner'
      ? 'simple A1-A2'
      : params.level === 'advanced'
        ? 'rich B2-C1'
        : 'clear B1-B2';

  const prompt = `Write a short ${levelLabel} English ${params.genre} story (3 paragraphs) about "${params.topic || 'learning a new skill'}".
Return ONLY valid JSON:
{"titleEn":"...","titleAr":"...","summaryAr":"...","paragraphs":[{"en":"...","ar":"..."}],"vocabulary":[{"word":"...","arabicMeaning":"...","partOfSpeech":"noun","phonetic":"/.../","exampleEn":"...","exampleAr":"..."}],"questions":[{"questionEn":"...","questionAr":"...","options":["...","...","...","..."],"correctIndex":0,"explanationAr":"..."}]}`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction: 'You are an English storyteller for Arabic learners. Return strictly valid JSON.',
    prompt,
    jsonMode: true,
    maxNewTokens: 650,
    timeoutMs: 28000,
  });

  const parsed = parseJsonFromLocalOutput<{
    titleEn?: string;
    titleAr?: string;
    summaryAr?: string;
    paragraphs?: Array<{ en?: string; ar?: string }>;
    vocabulary?: Array<Partial<ExtractedWordCandidate>>;
    questions?: Array<{
      questionEn?: string;
      questionAr?: string;
      options?: string[];
      correctIndex?: number;
      explanationAr?: string;
    }>;
  }>(text);

  const paragraphs = (parsed?.paragraphs ?? [])
    .filter((p) => p.en && p.en.trim().length > 10)
    .map((p) => ({
      en: String(p.en).trim(),
      ar: String(p.ar || 'اضغط على أي كلمة إنجليزية لقراءة ترجمتها ونطقها.').trim(),
    }));

  if (paragraphs.length > 0) {
    const cleanVocab: ExtractedWordCandidate[] = (parsed?.vocabulary ?? [])
      .filter((v) => v.word)
      .slice(0, 6)
      .map((v) => ({
        word: String(v.word).trim(),
        arabicMeaning: String(v.arabicMeaning || 'مفردة القصة').trim(),
        partOfSpeech: (v.partOfSpeech as PartOfSpeech) || 'other',
        phonetic: String(v.phonetic || `/${String(v.word).toLowerCase()}/`),
        exampleEn: String(v.exampleEn || paragraphs[0].en),
        exampleAr: String(v.exampleAr || paragraphs[0].ar),
        level: params.level,
      }));

    const cleanQuiz: StoryQuizQuestion[] = (parsed?.questions ?? [])
      .filter((q) => q.questionEn && Array.isArray(q.options) && q.options.length >= 2)
      .slice(0, 3)
      .map((q, qIdx) => {
        const opts = (q.options ?? []).map((optText, oIdx) => ({
          id: `opt-${qIdx}-${oIdx}`,
          textEn: String(optText),
          textAr: String(optText),
        }));
        const safeIdx =
          typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < opts.length
            ? q.correctIndex
            : 0;
        return {
          id: `q-local-${qIdx + 1}`,
          questionEn: String(q.questionEn),
          questionAr: String(q.questionAr || 'سؤال فهم حول القصة'),
          options: opts,
          correctOptionId: opts[safeIdx]?.id ?? opts[0].id,
          explanationAr: String(q.explanationAr || 'مذكور مباشرة في أحداث القصة.'),
          evidenceEn: paragraphs[0]?.en ?? '',
          evidenceAr: paragraphs[0]?.ar ?? '',
        };
      });

    return {
      id: `local-story-${Date.now()}`,
      titleEn: parsed?.titleEn?.trim() || `A Story About ${params.topic || 'Discovery'}`,
      titleAr: parsed?.titleAr?.trim() || `قصة قصيرة (${sourceLabel})`,
      level: params.level,
      genreAr: params.genre || 'قصة تعليمية',
      readTimeMin: Math.max(2, paragraphs.length),
      summaryAr:
        parsed?.summaryAr?.trim() || `قصة إنجليزية تعليمية مولّدة محلياً عبر ${sourceLabel}.`,
      paragraphs,
      vocabulary: cleanVocab,
      quiz: cleanQuiz,
      isCustomGenerated: true,
      isSavedForLater: true,
      createdAt: Date.now(),
    };
  }

  // If tiny model output plain story prose instead of JSON, wrap it cleanly into paragraphs
  const proseLines = text
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20)
    .slice(0, 4);

  if (proseLines.length === 0) {
    throw new Error('لم يتمكن الذكاء المحلي من صياغة القصة بشكل كامل.');
  }

  return {
    id: `local-story-${Date.now()}`,
    titleEn: params.topic ? `Story: ${params.topic}` : 'Local AI Story',
    titleAr: params.topic ? `قصة عن ${params.topic} (${sourceLabel})` : `قصة محلية (${sourceLabel})`,
    level: params.level,
    genreAr: params.genre || 'قصة تعليمية',
    readTimeMin: 2,
    summaryAr: `قصة مولّدة محلياً عبر ${sourceLabel} — اضغط على أي كلمة لقراءة معناها.`,
    paragraphs: proseLines.map((line) => ({
      en: line,
      ar: 'اضغط على أي كلمة إنجليزية داخل النص لعرض معناها ونطقها فوراً.',
    })),
    vocabulary: [],
    quiz: [],
    isCustomGenerated: true,
    isSavedForLater: true,
    createdAt: Date.now(),
  };
}

export async function generateReadingPassageWithLocalAi(params: {
  mode: 'article' | 'sentences';
  level: DifficultyLevel;
  topic: string;
  words: string[];
}): Promise<ReadingPassage> {
  const wordsHint = params.words.length > 0 ? `Include some of: ${params.words.slice(0, 6).join(', ')}.` : '';
  const prompt = `Write ${params.mode === 'sentences' ? '5 distinct practical English sentences' : 'a short 5-sentence English reading paragraph'} about "${params.topic}" at ${params.level} level. ${wordsHint}
Return ONLY valid JSON:
{"titleEn":"...","titleAr":"...","sentences":[{"en":"Sentence 1.","ar":"الترجمة بالعربية"}]}`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction: 'Return strictly valid JSON.',
    prompt,
    jsonMode: true,
    maxNewTokens: 420,
    timeoutMs: 22000,
  });

  const parsed = parseJsonFromLocalOutput<{
    titleEn?: string;
    titleAr?: string;
    sentences?: Array<string | { en?: string; ar?: string }>;
  }>(text);

  const normalizedSentences = (parsed?.sentences ?? [])
    .map((item) => {
      if (typeof item === 'string') {
        const cleanEn = item.trim();
        return cleanEn.length > 5
          ? { en: cleanEn, ar: 'اضغط على أي كلمة داخل الجملة لمعرفة معناها.' }
          : null;
      }
      const cleanEn = String(item?.en ?? '').trim();
      if (cleanEn.length <= 5) return null;
      return {
        en: cleanEn,
        ar: String(item?.ar ?? '').trim() || 'جملة تدريبية مولّدة محلياً.',
      };
    })
    .filter((s): s is { en: string; ar: string } => Boolean(s));

  const fallbackSentences =
    normalizedSentences.length > 0
      ? normalizedSentences
      : text
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 8)
          .slice(0, 6)
          .map((en) => ({
            en,
            ar: 'اضغط على أي كلمة داخل الجملة لمعرفة معناها.',
          }));

  if (fallbackSentences.length === 0) {
    throw new Error('تعذر توليد نص القراءة من الذكاء المحلي.');
  }

  return {
    id: `local-read-${Date.now()}`,
    titleEn: parsed?.titleEn?.trim() || `${params.topic} Reading`,
    titleAr: parsed?.titleAr?.trim() || `تدريب القراءة — ${params.topic} (${sourceLabel})`,
    mode: params.mode,
    topic: params.topic,
    level: params.level,
    sentences: fallbackSentences.slice(0, 7),
  };
}

export async function translateWithLocalAi(params: {
  text: string;
  direction: 'auto' | 'en-ar' | 'ar-en';
  specialty?: string;
}) {
  const clean = params.text.trim();
  const offlineHit = translateOfflineDictionary(clean, params.direction);
  if (!offlineHit.isNotFound && offlineHit.suggestedCard) {
    return {
      ...offlineHit,
      lookupSource: 'local' as const,
    };
  }

  const hasArabic = /[\u0600-\u06FF]/.test(clean);
  const srcLang: 'ar' | 'en' =
    params.direction === 'ar-en' || (params.direction === 'auto' && hasArabic) ? 'ar' : 'en';
  const tgtLang: 'ar' | 'en' = srcLang === 'ar' ? 'en' : 'ar';

  const prompt = `Translate this ${srcLang === 'ar' ? 'Arabic' : 'English'} word or phrase into ${tgtLang === 'en' ? 'English' : 'Arabic'}.
Input: "${clean}"
Return ONLY JSON:
{"translatedText":"...","wordEn":"...","arabicMeaning":"...","exampleEn":"...","exampleAr":"...","partOfSpeech":"noun","level":"intermediate"}`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction: 'You are an accurate English-Arabic bilingual dictionary. Return JSON only.',
    prompt,
    jsonMode: true,
    maxNewTokens: 220,
    timeoutMs: 18000,
  });

  const parsed = parseJsonFromLocalOutput<{
    translatedText?: string;
    wordEn?: string;
    arabicMeaning?: string;
    exampleEn?: string;
    exampleAr?: string;
    partOfSpeech?: string;
    level?: string;
  }>(text);

  const translated = (parsed?.translatedText || text).replace(/["`{}]/g, '').trim();
  if (!translated) {
    return offlineHit;
  }

  const wordEn = (parsed?.wordEn || (tgtLang === 'en' ? translated : clean)).trim();
  const meaningAr = (parsed?.arabicMeaning || (tgtLang === 'ar' ? translated : clean)).trim();
  const pos = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other'].includes(
    String(parsed?.partOfSpeech || '').toLowerCase()
  )
    ? (String(parsed?.partOfSpeech).toLowerCase() as PartOfSpeech)
    : 'other';
  const level = ['beginner', 'intermediate', 'advanced'].includes(
    String(parsed?.level || '').toLowerCase()
  )
    ? (String(parsed?.level).toLowerCase() as DifficultyLevel)
    : 'intermediate';

  return {
    sourceText: clean,
    translatedText: translated,
    sourceLang: srcLang,
    targetLang: tgtLang,
    relatedMatches: offlineHit.relatedMatches,
    suggestedCard: {
      word: wordEn,
      arabicMeaning: meaningAr,
      partOfSpeech: pos,
      phonetic: `/${wordEn.toLowerCase()}/`,
      exampleEn: parsed?.exampleEn?.trim() || `Example using "${wordEn}".`,
      exampleAr: parsed?.exampleAr?.trim() || `مثال يوضح استخدام (${meaningAr}).`,
      level,
    },
    translationMode: `local-ai (${sourceLabel})`,
    lookupSource: 'ai' as const,
    isNotFound: false,
  };
}

export async function extractVocabWithLocalAi(rawText: string): Promise<{
  sourceSummary: string;
  words: ExtractedWordCandidate[];
}> {
  const prompt = `Extract up to 12 useful English vocabulary words from this text with Arabic meanings.
Text: "${rawText.slice(0, 3500)}"
Return ONLY valid JSON:
{"sourceSummary":"ملخص قصير بالعربية","words":[{"word":"...","arabicMeaning":"...","partOfSpeech":"noun","phonetic":"/.../","exampleEn":"...","exampleAr":"...","level":"intermediate"}]}`;

  const { text, sourceLabel } = await generateWithLocalAi({
    systemInstruction: 'Extract vocabulary into strict JSON.',
    prompt,
    jsonMode: true,
    maxNewTokens: 600,
    timeoutMs: 26000,
  });

  const parsed = parseJsonFromLocalOutput<{
    sourceSummary?: string;
    words?: Array<Partial<ExtractedWordCandidate>>;
  }>(text);

  const words: ExtractedWordCandidate[] = (parsed?.words ?? [])
    .filter((w) => w.word && w.arabicMeaning)
    .slice(0, 20)
    .map((w) => ({
      word: String(w.word).trim(),
      arabicMeaning: String(w.arabicMeaning).trim(),
      partOfSpeech: (w.partOfSpeech as PartOfSpeech) || 'other',
      phonetic: String(w.phonetic || `/${String(w.word).toLowerCase()}/`),
      exampleEn: String(w.exampleEn || `Use ${w.word} in a sentence.`),
      exampleAr: String(w.exampleAr || `استخدم ${w.arabicMeaning} في جملة.`),
      level: (w.level as DifficultyLevel) || 'intermediate',
    }));

  if (words.length === 0) {
    throw new Error('لم تُستخرج كلمات واضحة من الذكاء المحلي.');
  }

  return {
    sourceSummary: parsed?.sourceSummary?.trim() || `تم الاستخراج محلياً عبر ${sourceLabel}.`,
    words,
  };
}

export function buildLocalFallbackWordsHint(words: VocabWord[]) {
  return words.slice(0, 8).map((w) => ({ word: w.word, arabicMeaning: w.arabicMeaning }));
}
