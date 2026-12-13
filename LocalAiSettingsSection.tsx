import React, { useEffect, useState } from 'react';
import {
  Check,
  Cpu,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {
  autoDiscoverAndLinkLocalAi,
  detectWebGpuSupport,
  downloadAndInstallLocalModel,
  generateWithLocalAi,
  getInAppCachedModelInfo,
  getLocalAiConfig,
  hasReadyLocalAi,
  IN_APP_LOCAL_MODEL_PRESETS,
  LOCAL_AI_CHANGED_EVENT,
  LocalAiConfig,
  LocalAiDiscoveryResult,
  LocalAiInstallProgress,
  saveLocalAiConfig,
  uninstallInAppLocalModel,
} from '../utils/localAi';

export function LocalAiSettingsSection() {
  const [config, setConfig] = useState<LocalAiConfig>(() => getLocalAiConfig());
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => getLocalAiConfig().installedInAppModelId || IN_APP_LOCAL_MODEL_PRESETS[0].id
  );
  const [customPortInput, setCustomPortInput] = useState<string>(
    () => getLocalAiConfig().customLocalPort || ''
  );
  const [isScanning, setIsScanning] = useState(false);
  const [scanResult, setScanResult] = useState<LocalAiDiscoveryResult | null>(null);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState<LocalAiInstallProgress | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [webGpuReady, setWebGpuReady] = useState<boolean | null>(null);
  const [hasCachedFiles, setHasCachedFiles] = useState<boolean>(false);

  useEffect(() => {
    void detectWebGpuSupport().then(setWebGpuReady);
    void getInAppCachedModelInfo().then((info) => setHasCachedFiles(info.hasCache));

    const handleChange = () => {
      setConfig(getLocalAiConfig());
      void getInAppCachedModelInfo().then((info) => setHasCachedFiles(info.hasCache));
    };
    window.addEventListener(LOCAL_AI_CHANGED_EVENT, handleChange);
    return () => window.removeEventListener(LOCAL_AI_CHANGED_EVENT, handleChange);
  }, []);

  const isReady = hasReadyLocalAi();

  async function handleAutoScanClick() {
    if (isScanning) return;
    setIsScanning(true);
    setScanResult(null);
    setInstallError(null);
    setTestOutput(null);
    setTestError(null);
    try {
      const cleanCustom = customPortInput.trim();
      if (cleanCustom !== (config.customLocalPort || '')) {
        saveLocalAiConfig({ customLocalPort: cleanCustom });
      }
      const res = await autoDiscoverAndLinkLocalAi({
        customPortOrUrl: cleanCustom || undefined,
      });
      setScanResult(res);
      setConfig(getLocalAiConfig());
    } catch (err) {
      setScanResult({
        foundEngines: [],
        linkedEngine: null,
        corsHintNeeded: false,
        messageAr:
          err instanceof Error ? err.message : 'تعذر إتمام البحث التلقائي عن الذكاء المحلي.',
      });
    } finally {
      setIsScanning(false);
    }
  }

  async function handleInstallInAppModel() {
    if (isInstalling) return;
    setIsInstalling(true);
    setInstallError(null);
    setTestOutput(null);
    setTestError(null);
    try {
      const updated = await downloadAndInstallLocalModel(selectedPresetId, (progress) => {
        setInstallProgress(progress);
      });
      setConfig(updated);
      setHasCachedFiles(true);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      setInstallError(
        rawMsg
          ? `تعذر تنزيل أو تثبيت النموذج المحلي (${rawMsg.slice(0, 120)}). تأكد من توفر اتصال عند التنزيل الأول ومساحة كافية في الجهاز.`
          : 'تعذر تنزيل النموذج المحلي حالياً. تأكد من الاتصال ومساحة التخزين.'
      );
      setInstallProgress(null);
    } finally {
      setIsInstalling(false);
    }
  }

  async function handleUninstallInAppModel() {
    setInstallError(null);
    setInstallProgress(null);
    const updated = await uninstallInAppLocalModel();
    setConfig(updated);
    setHasCachedFiles(false);
  }

  async function handleRunLiveTest() {
    if (isTesting || !isReady) return;
    setIsTesting(true);
    setTestOutput(null);
    setTestError(null);
    const started = performance.now();
    try {
      const res = await generateWithLocalAi({
        systemInstruction: 'Reply concisely in one short English sentence.',
        prompt: 'Write one simple encouraging English sentence using the word "learn".',
        maxNewTokens: 48,
        timeoutMs: 20000,
      });
      const sec = ((performance.now() - started) / 1000).toFixed(1);
      setTestOutput(`تم التشغيل بنجاح عبر (${res.sourceLabel}) خلال ${sec} ثانية: "${res.text}"`);
    } catch (err) {
      setTestError(
        err instanceof Error
          ? err.message
          : 'تعذر تشغيل اختبار الذكاء المحلي. جرّب إعادة البحث أو التنزيل.'
      );
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <section className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/35 dark:bg-indigo-950/15 p-4 space-y-4">
      {/* Header & Enable Toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              الذكاء الاصطناعي المحلي (بدون إنترنت أو عند ضعف السحابة)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              اربط ذكاءً محلياً موجوداً على هاتفك أو حاسوبك تلقائياً (مثل Ollama / LM Studio / ذكاء المتصفح) أو نزّل ذكاءً خفيفاً داخل التطبيق للعمل في التمارين والمحادثة والترجمة دون إنترنت.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={config.enabled}
          aria-label="تفعيل الذكاء الاصطناعي المحلي"
          onClick={() => setConfig(saveLocalAiConfig({ enabled: !config.enabled }))}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            config.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
              config.enabled ? '-translate-x-6' : '-translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Live Connection Status Box */}
      <div
        className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
          isReady
            ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isReady ? (
            <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <WifiOff className="h-4 w-4 text-slate-400 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="font-extrabold truncate">
              {isReady
                ? `متصل وجاهز: ${config.activeLabel || 'الذكاء المحلي'}`
                : 'لم يُربط ذكاء محلي بعد — اضغط البحث الأوتوماتيكي أو نزّل النموذج الخفيف'}
            </p>
            <p className="text-[11px] opacity-85">
              {webGpuReady === true
                ? 'تسريع الجهاز: WebGPU مدعوم (أداء سريع)'
                : webGpuReady === false
                  ? 'تشغيل متوافق مع المعالج العام (WASM) للهواتف والأجهزة كافة'
                  : 'جارٍ فحص تسريع الجهاز...'}
            </p>
          </div>
        </div>

        {isReady && (
          <button
            type="button"
            disabled={isTesting}
            onClick={() => void handleRunLiveTest()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer shrink-0"
          >
            {isTesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span>{isTesting ? 'جارٍ الاختبار...' : 'اختبار الآن'}</span>
          </button>
        )}
      </div>

      {testOutput && (
        <p className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs font-bold text-emerald-900 dark:text-emerald-200">
          {testOutput}
        </p>
      )}
      {testError && (
        <p className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-800 dark:text-rose-300">
          {testError}
        </p>
      )}

      {/* Priority Mode Selector */}
      <div className="space-y-1.5">
        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
          متى يستعين التطبيق بالذكاء المحلي؟
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setConfig(saveLocalAiConfig({ priorityMode: 'fallback' }))}
            className={`rounded-xl border px-3 py-2.5 text-start text-xs transition-colors cursor-pointer ${
              config.priorityMode === 'fallback'
                ? 'border-indigo-600 bg-indigo-600 text-white font-extrabold'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold hover:border-indigo-300'
            }`}
          >
            <div>تلقائي عند انقطاع الإنترنت أو ضعف السحابة</div>
            <div className={`text-[11px] mt-0.5 ${config.priorityMode === 'fallback' ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
              يستخدم السحابة أولاً ثم يتحول فوراً للمحلي (موصى به)
            </div>
          </button>

          <button
            type="button"
            onClick={() => setConfig(saveLocalAiConfig({ priorityMode: 'prefer-local' }))}
            className={`rounded-xl border px-3 py-2.5 text-start text-xs transition-colors cursor-pointer ${
              config.priorityMode === 'prefer-local'
                ? 'border-indigo-600 bg-indigo-600 text-white font-extrabold'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold hover:border-indigo-300'
            }`}
          >
            <div>تفضيل الذكاء المحلي دائماً في التمارين</div>
            <div className={`text-[11px] mt-0.5 ${config.priorityMode === 'prefer-local' ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
              يعتمد على الذكاء المحلي مباشرةً لتوفير الحصة والعمل أوفلاين
            </div>
          </button>
        </div>
      </div>

      {/* Action 1: Auto-Search & Auto-Link Local AI on Phone or PC */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
              1. ربط ذكاء محلي موجود على الهاتف أو الحاسوب
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              يفحص تلقائياً ذكاء المتصفح المدمج، Ollama (11434)، LM Studio (1234)، Jan / llama.cpp ويربطه أوتوماتيكياً.
            </p>
          </div>
          <button
            type="button"
            disabled={isScanning}
            onClick={() => void handleAutoScanClick()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-indigo-600 px-4 py-2.5 min-h-[42px] text-xs font-extrabold text-white hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-60 transition-colors cursor-pointer shrink-0"
          >
            {isScanning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            <span>
              {isScanning
                ? 'جارٍ البحث والربط...'
                : 'بحث أوتوماتيكي عن ذكاء محلي وربطه'}
            </span>
          </button>
        </div>

        {/* Optional Custom Loopback Port */}
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="local-ai-custom-port"
            className="text-[11px] font-semibold text-slate-600 dark:text-slate-400"
          >
            منفذ محلي إضافي (اختياري):
          </label>
          <input
            id="local-ai-custom-port"
            type="text"
            dir="ltr"
            value={customPortInput}
            onChange={(e) => setCustomPortInput(e.target.value)}
            placeholder="مثال: 11434 أو http://127.0.0.1:8080"
            className="flex-1 min-w-[180px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {/* Switch model if local server has multiple models */}
        {config.localServerEndpoint &&
          config.localServerAvailableModels &&
          config.localServerAvailableModels.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label
                htmlFor="local-ai-server-model"
                className="text-[11px] font-bold text-slate-700 dark:text-slate-300"
              >
                النموذج المختار على جهازك:
              </label>
              <select
                id="local-ai-server-model"
                dir="ltr"
                value={config.localServerModel || ''}
                onChange={(e) => {
                  const nextModel = e.target.value;
                  setConfig(
                    saveLocalAiConfig({
                      activeSource: 'local-server',
                      localServerModel: nextModel,
                      activeLabel: `${config.localServerKind === 'ollama' ? 'Ollama' : 'Local AI'} — ${nextModel}`,
                    })
                  );
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
              >
                {config.localServerAvailableModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}

        {scanResult && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
              scanResult.linkedEngine
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-900 dark:text-emerald-200'
                : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200'
            }`}
          >
            <p className="font-bold">{scanResult.messageAr}</p>
            {scanResult.corsHintNeeded && !scanResult.linkedEngine && (
              <p className="text-[11px] opacity-90">
                تلميح: إذا كان Ollama شغّالاً على الحاسوب، فعّل السماح بالوصول المحلي (
                <span dir="ltr" className="font-mono">
                  OLLAMA_ORIGINS=*
                </span>
                ) أو فعّل CORS في LM Studio ثم أعد البحث.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Action 2: Download & Auto-Install Lightweight In-App Local AI */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>2. تنزيل ذكاء خفيف محلي وتثبيته بالتطبيق أوتوماتيكياً</span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              يُحمّل لمرة واحدة ويُحفظ داخل التطبيق على الهاتف أو الحاسوب للعمل أوفلاين بالكامل.
            </p>
          </div>
          {config.installedInAppModelId && hasCachedFiles && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
              <Check className="h-3 w-3" />
              <span>مثبت بالتطبيق</span>
            </span>
          )}
        </div>

        {/* Preset Model Picker */}
        <div className="grid grid-cols-1 gap-2">
          {IN_APP_LOCAL_MODEL_PRESETS.map((preset) => {
            const isSelected = selectedPresetId === preset.id;
            const isInstalledPreset = config.installedInAppModelId === preset.id && hasCachedFiles;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isInstalling}
                onClick={() => setSelectedPresetId(preset.id)}
                className={`rounded-xl border p-2.5 text-start transition-colors cursor-pointer disabled:opacity-60 ${
                  isSelected
                    ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/35'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40 hover:border-indigo-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {preset.labelAr}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isInstalledPreset && (
                      <span className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        مثبّت
                      </span>
                    )}
                    <span
                      dir="ltr"
                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700 dark:text-slate-300"
                    >
                      {preset.sizeLabel}
                    </span>
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                  {preset.descriptionAr}
                </p>
              </button>
            );
          })}
        </div>

        {/* Download & Install Progress */}
        {installProgress && (
          <div className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
              <span className="truncate">{installProgress.messageAr}</span>
              <span className="font-mono tabular-nums shrink-0">{installProgress.progressPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-900/60">
              <div
                className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-300"
                style={{ width: `${installProgress.progressPct}%` }}
              />
            </div>
          </div>
        )}

        {installError && (
          <p className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-800 dark:text-rose-300">
            {installError}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isInstalling}
            onClick={() => void handleInstallInAppModel()}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-extrabold text-white transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isInstalling ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : config.installedInAppModelId === selectedPresetId && hasCachedFiles ? (
              <RefreshCw className="h-4 w-4" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>
              {isInstalling
                ? 'جارٍ التنزيل والتثبيت...'
                : config.installedInAppModelId === selectedPresetId && hasCachedFiles
                  ? 'تحديث وتفعيل النموذج المثبت'
                  : 'تنزيل الذكاء الخفيف وتثبيته بالتطبيق أوتوماتيكياً'}
            </span>
          </button>

          {config.installedInAppModelId && hasCachedFiles && !isInstalling && (
            <button
              type="button"
              onClick={() => void handleUninstallInAppModel()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-3 py-2.5 min-h-[42px] text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>حذف النموذج</span>
            </button>
          )}
        </div>

        {/* Activate in-app model if user also has a server linked */}
        {config.installedInAppModelId &&
          hasCachedFiles &&
          config.activeSource !== 'in-app-model' && (
            <button
              type="button"
              onClick={() => {
                const preset = IN_APP_LOCAL_MODEL_PRESETS.find(
                  (p) => p.id === config.installedInAppModelId
                );
                setConfig(
                  saveLocalAiConfig({
                    enabled: true,
                    activeSource: 'in-app-model',
                    activeLabel: preset
                      ? `${preset.labelAr} (${config.installedInAppDevice === 'webgpu' ? 'GPU' : 'CPU'})`
                      : config.installedInAppModelId || 'الذكاء الخفيف المثبت',
                  })
                );
              }}
              className="text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
            >
              تبديل المحرك النشط إلى النموذج المثبت داخل التطبيق
            </button>
          )}
      </div>
    </section>
  );
}
