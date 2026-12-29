import type {
  Contestant,
  RepoFile,
  RepoRevision,
  RepoSnapshot,
  RoundRecord,
  TournamentConfig,
  TournamentState,
} from '../types/arena';

export const DEFAULT_TOURNAMENT_CONFIG: TournamentConfig = {
  survivalThreshold: 65,
  minSubstantiveLines: 6,
  executionMode: 'sandbox',
  strictHallucinationElimination: true,
  enableAiSemanticAudit: false,
};

export function createDefaultContestants(geminiAvailable = true): Contestant[] {
  return [
    {
      id: 'gemini-helium-builtin',
      name: 'Gemini 4 Flash',
      protocol: 'builtin-gemini',
      endpointUrl: 'server://gemini/interactions',
      modelId: 'gemini-helium',
      hasServerKey: geminiAvailable,
      maskedKey: geminiAvailable ? 'Server Env (Configured)' : 'Server Env (Missing)',
      status: 'surviving',
      roundsSurvived: 0,
      totalScore: 0,
      averageScore: 0,
      totalTokensUsed: 0,
      averageLatencyMs: 0,
      efficiencyIndex: 0,
      sandboxProfile: 'architect',
    },
    {
      id: 'openai-gpt4o-slot',
      name: 'GPT-4o Relay',
      protocol: 'openai-compatible',
      endpointUrl: 'https://api.openai.com/v1/chat/completions',
      modelId: 'gpt-4o',
      hasServerKey: false,
      maskedKey: 'Not set (Sandbox ready)',
      status: 'surviving',
      roundsSurvived: 0,
      totalScore: 0,
      averageScore: 0,
      totalTokensUsed: 0,
      averageLatencyMs: 0,
      efficiencyIndex: 0,
      sandboxProfile: 'optimizer',
    },
    {
      id: 'anthropic-sonnet-slot',
      name: 'Claude Sonnet',
      protocol: 'anthropic',
      endpointUrl: 'https://api.anthropic.com/v1/messages',
      modelId: 'claude-3-7-sonnet-latest',
      hasServerKey: false,
      maskedKey: 'Not set (Sandbox ready)',
      status: 'surviving',
      roundsSurvived: 0,
      totalScore: 0,
      averageScore: 0,
      totalTokensUsed: 0,
      averageLatencyMs: 0,
      efficiencyIndex: 0,
      sandboxProfile: 'minor-tweaker',
    },
    {
      id: 'deepseek-r1-slot',
      name: 'DeepSeek Coder',
      protocol: 'openai-compatible',
      endpointUrl: 'https://api.deepseek.com/v1/chat/completions',
      modelId: 'deepseek-reasoner',
      hasServerKey: false,
      maskedKey: 'Not set (Sandbox ready)',
      status: 'surviving',
      roundsSurvived: 0,
      totalScore: 0,
      averageScore: 0,
      totalTokensUsed: 0,
      averageLatencyMs: 0,
      efficiencyIndex: 0,
      sandboxProfile: 'hallucinator',
    },
  ];
}

export function getSurvivingContestants(contestants: Contestant[]): Contestant[] {
  return contestants.filter((c) => c.status === 'surviving' || c.status === 'champion');
}

export function getActiveContestant(state: TournamentState): Contestant | null {
  if (state.status === 'completed') return null;
  const survivors = state.contestants.filter((c) => c.status === 'surviving');
  if (survivors.length === 0) return null;

  // Find next surviving contestant at or after activeTurnIndex
  const total = state.contestants.length;
  for (let offset = 0; offset < total; offset++) {
    const idx = (state.activeTurnIndex + offset) % total;
    if (state.contestants[idx]?.status === 'surviving') {
      return state.contestants[idx];
    }
  }
  return null;
}

function findNextSurvivingIndex(contestants: Contestant[], afterIndex: number): number {
  const total = contestants.length;
  if (total === 0) return 0;
  for (let offset = 1; offset <= total; offset++) {
    const idx = (afterIndex + offset) % total;
    if (contestants[idx]?.status === 'surviving') {
      return idx;
    }
  }
  return 0;
}

/**
 * Pure tournament state transition after a contestant finishes its single attempt.
 * Commits patches on pass, rolls back and eliminates on failure, and crowns champion
 * when exactly one survivor remains.
 */
export function applyTurnResult(
  state: TournamentState,
  roundRecord: RoundRecord,
  committedFiles: RepoFile[]
): TournamentState {
  const actedIndex = state.contestants.findIndex((c) => c.id === roundRecord.contestantId);
  const passed = roundRecord.evaluation.passed;

  const updatedContestants: Contestant[] = state.contestants.map((c) => {
    if (c.id !== roundRecord.contestantId) return c;

    const priorTurns = state.rounds.filter((r) => r.contestantId === c.id).length;
    const nextTurns = priorTurns + 1;
    const nextTotalScore = c.totalScore + roundRecord.evaluation.score.total;
    const nextTokens = c.totalTokensUsed + roundRecord.totalTokens;
    const prevTotalLatency = c.averageLatencyMs * priorTurns;
    const nextAvgLatency = Math.round((prevTotalLatency + roundRecord.totalLatencyMs) / nextTurns);
    const totalImpact =
      state.rounds
        .filter((r) => r.contestantId === c.id)
        .reduce((acc, r) => acc + r.evaluation.score.impact, 0) +
      roundRecord.evaluation.score.impact;
    const nextEfficiencyIndex = Number(((totalImpact / Math.max(100, nextTokens)) * 1000).toFixed(2));

    if (passed) {
      return {
        ...c,
        roundsSurvived: c.roundsSurvived + 1,
        totalScore: nextTotalScore,
        averageScore: Math.round(nextTotalScore / nextTurns),
        totalTokensUsed: nextTokens,
        averageLatencyMs: nextAvgLatency,
        efficiencyIndex: nextEfficiencyIndex,
      };
    }

    return {
      ...c,
      status: 'eliminated',
      eliminatedRound: roundRecord.roundNumber,
      eliminationReason: roundRecord.evaluation.reason,
      totalScore: nextTotalScore,
      averageScore: Math.round(nextTotalScore / nextTurns),
      totalTokensUsed: nextTokens,
      averageLatencyMs: nextAvgLatency,
      efficiencyIndex: nextEfficiencyIndex,
    };
  });

  // Update repository only when accepted; otherwise preserve exact prior revision (rollback)
  let nextRepo: RepoSnapshot = state.repo;
  if (passed) {
    const nextRevisionNumber = state.repo.revision + 1;
    const revisionEntry: RepoRevision = {
      revision: nextRevisionNumber,
      timestamp: roundRecord.timestamp,
      authorContestantId: roundRecord.contestantId,
      authorName: roundRecord.contestantName,
      summary: roundRecord.phaseTwo.commitTitle || roundRecord.phaseTwo.summary,
      filesChanged: roundRecord.evaluation.netFilesTouched,
      linesAdded: roundRecord.evaluation.substantiveLinesAdded,
      linesRemoved: roundRecord.evaluation.substantiveLinesRemoved,
      unifiedDiff: roundRecord.unifiedDiff,
    };

    nextRepo = {
      ...state.repo,
      revision: nextRevisionNumber,
      files: committedFiles,
      history: [...state.repo.history, revisionEntry],
    };
  }

  const remainingSurvivors = updatedContestants.filter((c) => c.status === 'surviving');
  let championId: string | null = state.championId;
  let nextStatus: TournamentState['status'] = 'running';

  // Last AI standing rule: when multiple contestants entered and exactly 1 remains, crown it!
  if (updatedContestants.length >= 2 && remainingSurvivors.length === 1) {
    championId = remainingSurvivors[0].id;
    nextStatus = 'completed';
    for (let i = 0; i < updatedContestants.length; i++) {
      if (updatedContestants[i].id === championId) {
        updatedContestants[i] = { ...updatedContestants[i], status: 'champion' };
      }
    }
  } else if (remainingSurvivors.length === 0) {
    championId = null;
    nextStatus = 'completed';
  }

  const nextTurnIndex =
    actedIndex >= 0 ? findNextSurvivingIndex(updatedContestants, actedIndex) : 0;

  return {
    ...state,
    status: nextStatus,
    currentRound: state.currentRound + 1,
    activeTurnIndex: nextTurnIndex,
    championId,
    contestants: updatedContestants,
    repo: nextRepo,
    rounds: [...state.rounds, roundRecord],
  };
}

export function resetTournamentRun(state: TournamentState, baseRepo: RepoSnapshot): TournamentState {
  return {
    ...state,
    status: 'idle',
    currentRound: 1,
    activeTurnIndex: 0,
    championId: null,
    contestants: state.contestants.map((c) => ({
      ...c,
      status: 'surviving',
      eliminatedRound: undefined,
      eliminationReason: undefined,
      roundsSurvived: 0,
      totalScore: 0,
      averageScore: 0,
      totalTokensUsed: 0,
      averageLatencyMs: 0,
      efficiencyIndex: 0,
    })),
    repo: baseRepo,
    rounds: [],
  };
}

export function rankContestants(contestants: Contestant[]): Contestant[] {
  return [...contestants].sort((a, b) => {
    const statusWeight = (s: Contestant['status']) =>
      s === 'champion' ? 3 : s === 'surviving' ? 2 : 1;
    const sw = statusWeight(b.status) - statusWeight(a.status);
    if (sw !== 0) return sw;
    if (b.roundsSurvived !== a.roundsSurvived) return b.roundsSurvived - a.roundsSurvived;
    if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
    return b.efficiencyIndex - a.efficiencyIndex;
  });
}
