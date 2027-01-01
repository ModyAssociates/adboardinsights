import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { OnboardingWizard } from './components/OnboardingWizard';
import { useAppStore } from './store/app-store';

export function App() {
  const bootstrapped = useAppStore((s) => s.bootstrapped);
  const config = useAppStore((s) => s.config);
  const keyStatuses = useAppStore((s) => s.keyStatuses);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const refreshConfigAndWorkspace = useAppStore((s) => s.refreshConfigAndWorkspace);

  const handleInterimEvent = useAppStore((s) => s.handleInterimEvent);
  const handleFinalTurns = useAppStore((s) => s.handleFinalTurns);
  const handleSttStatus = useAppStore((s) => s.handleSttStatus);
  const handleRecordingStats = useAppStore((s) => s.handleRecordingStats);
  const handleUploadProgress = useAppStore((s) => s.handleUploadProgress);
  const handleVoiceprintDownload = useAppStore((s) => s.handleVoiceprintDownload);
  const handleIntroSuggestion = useAppStore((s) => s.handleIntroSuggestion);
  const handleDeckProgress = useAppStore((s) => s.handleDeckProgress);
  const handleActiveSlide = useAppStore((s) => s.handleActiveSlide);
  const handleAgentInsights = useAppStore((s) => s.handleAgentInsights);
  const handleAgentStatus = useAppStore((s) => s.handleAgentStatus);
  const handleTalkTime = useAppStore((s) => s.handleTalkTime);
  const handleSummaryProgress = useAppStore((s) => s.handleSummaryProgress);

  useEffect(() => {
    void bootstrap();

    const unsubs = [
      window.adboardApi.onInterimTranscript(handleInterimEvent),
      window.adboardApi.onFinalTranscript(handleFinalTurns),
      window.adboardApi.onSttStatus(handleSttStatus),
      window.adboardApi.onRecordingStats(handleRecordingStats),
      window.adboardApi.onUploadProgress(handleUploadProgress),
      window.adboardApi.onVoiceprintDownload(handleVoiceprintDownload),
      window.adboardApi.onIntroSuggestion(handleIntroSuggestion),
      window.adboardApi.onDeckProgress(handleDeckProgress),
      window.adboardApi.onActiveSlide(handleActiveSlide),
      window.adboardApi.onAgentInsights(handleAgentInsights),
      window.adboardApi.onAgentStatus(handleAgentStatus),
      window.adboardApi.onTalkTime(handleTalkTime),
      window.adboardApi.onSummaryProgress(handleSummaryProgress)
    ];

    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [
    bootstrap,
    handleActiveSlide,
    handleAgentInsights,
    handleAgentStatus,
    handleDeckProgress,
    handleFinalTurns,
    handleInterimEvent,
    handleIntroSuggestion,
    handleRecordingStats,
    handleSttStatus,
    handleSummaryProgress,
    handleTalkTime,
    handleUploadProgress,
    handleVoiceprintDownload
  ]);

  const themeMode = config?.theme ?? 'light';
  useEffect(() => {
    if (!bootstrapped) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark =
        themeMode === 'dark' || (themeMode === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', isDark);
      void window.adboardApi.syncWindowTheme(themeMode, isDark).catch(() => {});
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [bootstrapped, themeMode]);

  if (!bootstrapped || !config) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 text-slate-600 gap-2 text-sm">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
        Loading local workspace...
      </div>
    );
  }

  if (!config.onboardingCompleted || !config.workspaceRootPath) {
    return (
      <OnboardingWizard
        config={config}
        keyStatuses={keyStatuses}
        onRefresh={refreshConfigAndWorkspace}
      />
    );
  }

  return <AppShell />;
}

export default App;
