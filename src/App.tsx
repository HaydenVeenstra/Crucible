import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, Play } from 'lucide-react';
import type {
  AIProviderProtocol,
  Contestant,
  ExecutionMode,
  RepoFile,
  RepoSnapshot,
  RoundRecord,
  TournamentState,
} from './types/arena';
import {
  applyTurnResult,
  createDefaultContestants,
  DEFAULT_TOURNAMENT_CONFIG,
  getActiveContestant,
  resetTournamentRun,
} from './engine/tournament';
import { Sidebar, type WorkspaceTab } from './components/Sidebar';
import { ArenaView } from './components/ArenaView';
import { ContestantsView } from './components/ContestantsView';
import { RepositoryView } from './components/RepositoryView';
import { MetricsView } from './components/MetricsView';
import { HistoryView } from './components/HistoryView';

const STORAGE_KEY = 'crucible.workspace.v1';

const FALLBACK_SELF_REPO: RepoSnapshot = {
  sourceType: 'self',
  repoSlug: 'self/crucible-orchestrator',
  branch: 'main',
  revision: 0,
  history: [],
  files: [
    {
      path: 'REPO_CONTRACT.md',
      language: 'markdown',
      sizeBytes: 420,
      content:
        '# Crucible Self-Improvement Repository Contract\n\nPreserve module exports, zero hallucinated paths, and two-phase self-prompting coherence.',
    },
    {
      path: 'src/engine/diff.ts',
      language: 'typescript',
      sizeBytes: 180,
      content:
        'export function isSubstantiveCodeLine(rawLine: string): boolean {\n  const line = rawLine.trim();\n  return line.length > 0 && !line.startsWith("//");\n}\n',
    },
  ],
};

function loadInitialState(): TournamentState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TournamentState>;
      if (parsed && Array.isArray(parsed.contestants) && parsed.repo && parsed.config) {
        return {
          status: parsed.status ?? 'idle',
          currentRound: parsed.currentRound ?? 1,
          activeTurnIndex: parsed.activeTurnIndex ?? 0,
          championId: parsed.championId ?? null,
          config: { ...DEFAULT_TOURNAMENT_CONFIG, ...parsed.config },
          contestants: parsed.contestants,
          repo: parsed.repo,
          rounds: Array.isArray(parsed.rounds) ? parsed.rounds : [],
        };
      }
    }
  } catch {
    // Ignore corrupt local state
  }

  return {
    status: 'idle',
    currentRound: 1,
    activeTurnIndex: 0,
    championId: null,
    config: DEFAULT_TOURNAMENT_CONFIG,
    contestants: createDefaultContestants(true),
    repo: FALLBACK_SELF_REPO,
    rounds: [],
  };
}

const TAB_LABELS: Record<WorkspaceTab, string> = {
  arena: 'Arena',
  contestants: 'Contestants',
  repository: 'Repository',
  metrics: 'Metrics',
  history: 'History',
};

export default function App() {
  const [state, setState] = useState<TournamentState>(() => loadInitialState());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('arena');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [baseRepoSnapshot, setBaseRepoSnapshot] = useState<RepoSnapshot>(FALLBACK_SELF_REPO);
  const [isLoadingRepo, setIsLoadingRepo] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);

  const [isExecuting, setIsExecuting] = useState(false);
  const [executingStepLabel, setExecutingStepLabel] = useState('Executing...');
  const [isAutoRunning, setIsAutoRunning] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const autoRunRef = useRef(false);
  autoRunRef.current = isAutoRunning;

  // Persist tournament metadata & snapshot (never stores external API keys!)
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors on large imported repos
    }
  }, [state]);

  // Hydrate health status & real read-only self-repo snapshot from Express server
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      try {
        const [healthRes, selfRes] = await Promise.all([
          fetch('/api/health'),
          fetch('/api/repo/self'),
        ]);

        if (!cancelled && healthRes.ok) {
          const health = (await healthRes.json()) as { geminiConfigured?: boolean };
          const configured = Boolean(health.geminiConfigured);
          setGeminiConfigured(configured);
          setState((prev) => ({
            ...prev,
            contestants: prev.contestants.map((c) =>
              c.protocol === 'builtin-gemini'
                ? {
                    ...c,
                    hasServerKey: configured,
                    maskedKey: configured
                      ? 'Server Env (Configured)'
                      : 'Server Env (Missing)',
                  }
                : c
            ),
          }));
        }

        if (!cancelled && selfRes.ok) {
          const data = (await selfRes.json()) as { snapshot?: RepoSnapshot };
          if (data.snapshot) {
            setBaseRepoSnapshot(data.snapshot);
            setState((prev) => {
              // Only overwrite repo if it's still untouched at rev 0 on self-repo
              if (
                prev.repo.sourceType === 'self' &&
                prev.repo.revision === 0 &&
                prev.rounds.length === 0
              ) {
                return { ...prev, repo: data.snapshot! };
              }
              return prev;
            });
          }
        }
      } catch {
        // Fallback snapshot already loaded
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const executeSingleTurn = useCallback(async (): Promise<TournamentState | null> => {
    const current = stateRef.current;
    const active = getActiveContestant(current);
    if (!active || current.status === 'completed') {
      setIsAutoRunning(false);
      return null;
    }

    setErrorBanner(null);
    setIsExecuting(true);
    setExecutingStepLabel(`Phase 1 · ${active.name} synthesizing self-prompt...`);

    try {
      const response = await fetch('/api/turn/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: current,
          contestant: active,
          config: current.config,
          repo: current.repo,
        }),
      });

      const payload = (await response.json()) as {
        roundRecord?: RoundRecord;
        committedFiles?: RepoFile[];
        error?: string;
      };

      if (!response.ok || !payload.roundRecord || !payload.committedFiles) {
        throw new Error(payload.error ?? `Server error (HTTP ${response.status}).`);
      }

      setExecutingStepLabel('Phase 3 · Judging coherence & updating standings...');
      const nextState = applyTurnResult(
        stateRef.current,
        payload.roundRecord,
        payload.committedFiles
      );
      setState(nextState);
      stateRef.current = nextState;

      if (nextState.status === 'completed') {
        setIsAutoRunning(false);
      }
      return nextState;
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Failed to execute AI turn.'
      );
      setIsAutoRunning(false);
      return null;
    } finally {
      setIsExecuting(false);
    }
  }, []);

  // Auto-gauntlet loop steps round-by-round until one champion remains
  useEffect(() => {
    if (!isAutoRunning || isExecuting) return;
    if (state.status === 'completed') {
      setIsAutoRunning(false);
      return;
    }

    const timer = window.setTimeout(() => {
      if (autoRunRef.current) {
        void executeSingleTurn();
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [isAutoRunning, isExecuting, state.status, state.currentRound, executeSingleTurn]);

  const handleResetRun = () => {
    setIsAutoRunning(false);
    setErrorBanner(null);
    setState((prev) => resetTournamentRun(prev, baseRepoSnapshot));
  };

  const handleChangeMode = (mode: ExecutionMode) => {
    setErrorBanner(null);
    setState((prev) => ({
      ...prev,
      config: { ...prev.config, executionMode: mode },
    }));
  };

  const handleChangeThreshold = (threshold: number) => {
    setState((prev) => ({
      ...prev,
      config: { ...prev.config, survivalThreshold: threshold },
    }));
  };

  const handleAddContestant = async (input: {
    name: string;
    protocol: AIProviderProtocol;
    endpointUrl: string;
    modelId: string;
    apiKey: string;
    sandboxProfile: Contestant['sandboxProfile'];
  }): Promise<{ ok: boolean; error?: string }> => {
    if (input.protocol !== 'builtin-gemini') {
      const valRes = await fetch('/api/credentials/validate-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpointUrl: input.endpointUrl }),
      });
      const valData = (await valRes.json()) as { ok?: boolean; error?: string };
      if (!valRes.ok || !valData.ok) {
        return { ok: false, error: valData.error ?? 'Invalid external HTTPS API endpoint.' };
      }
    }

    const id = `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    let hasServerKey = input.protocol === 'builtin-gemini' ? geminiConfigured : false;
    let maskedKey =
      input.protocol === 'builtin-gemini'
        ? geminiConfigured
          ? 'Server Env (Configured)'
          : 'Server Env (Missing)'
        : 'Not set (Sandbox ready)';

    if (input.protocol !== 'builtin-gemini' && input.apiKey) {
      const credRes = await fetch('/api/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contestantId: id, apiKey: input.apiKey }),
      });
      if (credRes.ok) {
        const credData = (await credRes.json()) as {
          hasServerKey: boolean;
          maskedKey: string;
        };
        hasServerKey = credData.hasServerKey;
        maskedKey = credData.maskedKey;
      }
    }

    const newContestant: Contestant = {
      id,
      name: input.name,
      protocol: input.protocol,
      endpointUrl: input.endpointUrl,
      modelId: input.modelId,
      hasServerKey,
      maskedKey,
      status: 'surviving',
      roundsSurvived: 0,
      totalScore: 0,
      averageScore: 0,
      totalTokensUsed: 0,
      averageLatencyMs: 0,
      efficiencyIndex: 0,
      sandboxProfile: input.sandboxProfile,
    };

    setState((prev) => {
      const reopened = prev.status === 'completed';
      const existing = reopened
        ? prev.contestants.map((c) =>
            c.status === 'champion' ? { ...c, status: 'surviving' as const } : c
          )
        : prev.contestants;
      return {
        ...prev,
        status: reopened ? 'running' : prev.status,
        championId: reopened ? null : prev.championId,
        contestants: [...existing, newContestant],
      };
    });

    return { ok: true };
  };

  const handleRemoveContestant = (id: string) => {
    void fetch(`/api/credentials/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setState((prev) => {
      if (prev.contestants.length <= 2) return prev;
      const nextList = prev.contestants.filter((c) => c.id !== id);
      return {
        ...prev,
        contestants: nextList,
        activeTurnIndex: prev.activeTurnIndex % Math.max(1, nextList.length),
      };
    });
  };

  const handleUpdateServerKey = async (
    contestantId: string,
    apiKey: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch('/api/credentials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contestantId, apiKey }),
    });
    const data = (await res.json()) as {
      hasServerKey?: boolean;
      maskedKey?: string;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error ?? 'Failed to save key.' };
    }
    setState((prev) => ({
      ...prev,
      contestants: prev.contestants.map((c) =>
        c.id === contestantId
          ? {
              ...c,
              hasServerKey: Boolean(data.hasServerKey),
              maskedKey: data.maskedKey ?? 'Not set (Sandbox ready)',
            }
          : c
      ),
    }));
    return { ok: true };
  };

  const handleLoadSelfRepo = async () => {
    setIsLoadingRepo(true);
    setRepoError(null);
    try {
      const res = await fetch('/api/repo/self');
      const data = (await res.json()) as { snapshot?: RepoSnapshot; error?: string };
      if (!res.ok || !data.snapshot) {
        throw new Error(data.error ?? 'Unable to load workspace repository.');
      }
      setBaseRepoSnapshot(data.snapshot);
      setState((prev) => resetTournamentRun(prev, data.snapshot!));
    } catch (err) {
      setRepoError(err instanceof Error ? err.message : 'Unable to load self repository.');
    } finally {
      setIsLoadingRepo(false);
    }
  };

  const handleImportGitHub = async (input: {
    repoSlug: string;
    branch: string;
    githubToken: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    setRepoError(null);
    const res = await fetch('/api/repo/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as { snapshot?: RepoSnapshot; error?: string };
    if (!res.ok || !data.snapshot) {
      return { ok: false, error: data.error ?? 'GitHub import failed.' };
    }
    setBaseRepoSnapshot(data.snapshot);
    setState((prev) => resetTournamentRun(prev, data.snapshot!));
    return { ok: true };
  };

  const activeContestant = getActiveContestant(state);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        state={state}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="lg:pl-64">
        {/* Strict Top Bar Contract: Breadcrumb left + 1 Primary Action right */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 whitespace-nowrap truncate">
              <span className="font-display font-semibold text-slate-900">Crucible</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-slate-700">{TAB_LABELS[activeTab]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('arena');
                void executeSingleTurn();
              }}
              disabled={isExecuting || !activeContestant || state.status === 'completed'}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{isExecuting ? 'Running Turn...' : 'Run Next Turn'}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-8">
          {activeTab === 'arena' && (
            <ArenaView
              state={state}
              isExecuting={isExecuting}
              executingStepLabel={executingStepLabel}
              isAutoRunning={isAutoRunning}
              errorBanner={errorBanner}
              onRunTurn={() => void executeSingleTurn()}
              onToggleAutoRun={() => setIsAutoRunning((v) => !v)}
              onResetRun={handleResetRun}
              onChangeMode={handleChangeMode}
              onChangeThreshold={handleChangeThreshold}
              onOpenContestants={() => setActiveTab('contestants')}
            />
          )}

          {activeTab === 'contestants' && (
            <ContestantsView
              contestants={state.contestants}
              geminiConfigured={geminiConfigured}
              onAddContestant={handleAddContestant}
              onRemoveContestant={handleRemoveContestant}
              onUpdateServerKey={handleUpdateServerKey}
            />
          )}

          {activeTab === 'repository' && (
            <RepositoryView
              repo={state.repo}
              isLoadingRepo={isLoadingRepo}
              repoError={repoError}
              onLoadSelfRepo={handleLoadSelfRepo}
              onImportGitHub={handleImportGitHub}
            />
          )}

          {activeTab === 'metrics' && <MetricsView state={state} />}

          {activeTab === 'history' && <HistoryView rounds={state.rounds} />}
        </main>
      </div>
    </div>
  );
}
