import {
  AlertTriangle,
  Award,
  CheckCircle2,
  FastForward,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  Contestant,
  ExecutionMode,
  RoundRecord,
  TournamentState,
} from '../types/arena';
import { getActiveContestant } from '../engine/tournament';
import { DiffViewer } from './DiffViewer';

interface ArenaViewProps {
  state: TournamentState;
  isExecuting: boolean;
  executingStepLabel: string;
  isAutoRunning: boolean;
  errorBanner: string | null;
  onRunTurn: () => void;
  onToggleAutoRun: () => void;
  onResetRun: () => void;
  onChangeMode: (mode: ExecutionMode) => void;
  onChangeThreshold: (threshold: number) => void;
  onOpenContestants: () => void;
}

function formatStatusLabel(contestant: Contestant, isUpNext: boolean): { text: string; tone: string } {
  if (contestant.status === 'champion') {
    return { text: 'Champion', tone: 'text-emerald-700 font-semibold' };
  }
  if (contestant.status === 'eliminated') {
    return {
      text: `Eliminated · R${contestant.eliminatedRound ?? '?'}`,
      tone: 'text-rose-700 font-medium',
    };
  }
  if (isUpNext) {
    return { text: 'Active Turn', tone: 'text-blue-700 font-semibold' };
  }
  return { text: 'Surviving', tone: 'text-slate-600' };
}

export function ArenaView({
  state,
  isExecuting,
  executingStepLabel,
  isAutoRunning,
  errorBanner,
  onRunTurn,
  onToggleAutoRun,
  onResetRun,
  onChangeMode,
  onChangeThreshold,
  onOpenContestants,
}: ArenaViewProps) {
  const activeContestant = getActiveContestant(state);
  const champion = state.championId
    ? state.contestants.find((c) => c.id === state.championId) ?? null
    : null;
  const latestRound: RoundRecord | null =
    state.rounds.length > 0 ? state.rounds[state.rounds.length - 1] : null;
  const survivors = state.contestants.filter((c) => c.status !== 'eliminated');

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar */}
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Self-Improvement Elimination Gauntlet
          </h1>
          <p className="text-sm text-slate-600">
            Each AI analyzes the repo, engineers its own prompt, reinjects it for one commit attempt, and is eliminated on failure.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 xl:flex-nowrap shrink-0">
          {/* Execution Mode Segmented Control */}
          <div className="inline-flex items-center rounded-lg bg-slate-100 p-1 shrink-0" role="group" aria-label="Execution mode">
            <button
              type="button"
              onClick={() => onChangeMode('sandbox')}
              disabled={isExecuting}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                state.config.executionMode === 'sandbox'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sandbox
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('live')}
              disabled={isExecuting}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                state.config.executionMode === 'live'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Live API
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-600 shrink-0 whitespace-nowrap">
            <span>Pass Score</span>
            <select
              aria-label="Minimum survival score"
              value={state.config.survivalThreshold}
              onChange={(e) => onChangeThreshold(Number(e.target.value))}
              disabled={isExecuting}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value={60}>60 / 100</option>
              <option value={65}>65 / 100</option>
              <option value={75}>75 / 100</option>
              <option value={80}>80 / 100</option>
            </select>
          </label>

          <button
            type="button"
            onClick={onToggleAutoRun}
            disabled={state.status === 'completed' || state.contestants.length < 2}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FastForward className="h-3.5 w-3.5" />
            <span>{isAutoRunning ? 'Stop Auto-Run' : 'Run Auto-Gauntlet'}</span>
          </button>

          <button
            type="button"
            onClick={onResetRun}
            disabled={isExecuting}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </section>

      {errorBanner && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* Champion Banner */}
      {state.status === 'completed' && (
        <section
          data-testid="champion-banner"
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-6"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                <Award className="h-4 w-4" />
                <span>Tournament Complete · Last Survivor Standing</span>
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-900">
                {champion
                  ? `${champion.name} won the Crucible gauntlet`
                  : 'All contestants were eliminated'}
              </h2>
              {champion && (
                <p className="text-sm text-slate-700 font-mono tabular-nums">
                  Model {champion.modelId} · {champion.roundsSurvived}{' '}
                  {champion.roundsSurvived === 1 ? 'round' : 'rounds'} survived · Avg score{' '}
                  {champion.averageScore}/100 · Efficiency {champion.efficiencyIndex} pts/1k tok · Repo at r
                  {state.repo.revision}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onResetRun}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Start New Gauntlet</span>
            </button>
          </div>
        </section>
      )}

      {/* Main Split: Survivor Queue (left) + Two-Phase Execution Stage (right) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Survivor Queue */}
        <section className="rounded-xl border border-slate-200 bg-white xl:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Turn Queue</h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Round {state.currentRound} · {survivors.length} remaining
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenContestants}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Manage AIs
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {state.contestants.map((contestant) => {
              const isUpNext = activeContestant?.id === contestant.id && state.status !== 'completed';
              const statusMeta = formatStatusLabel(contestant, isUpNext);
              return (
                <div
                  key={contestant.id}
                  data-testid={`queue-contestant-${contestant.id}`}
                  className={`px-5 py-3.5 transition-colors ${
                    isUpNext ? 'bg-blue-50/60' : contestant.status === 'eliminated' ? 'opacity-65' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {contestant.name}
                      </div>
                      <div className="truncate font-mono text-xs text-slate-500">
                        {contestant.modelId}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-xs ${statusMeta.tone}`}>{statusMeta.text}</div>
                      <div className="font-mono text-xs tabular-nums text-slate-500">
                        {contestant.averageScore > 0 ? `${contestant.averageScore} pts` : 'Pending'}
                      </div>
                    </div>
                  </div>
                  {contestant.status === 'eliminated' && contestant.eliminationReason && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-rose-700">
                      {contestant.eliminationReason}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {activeContestant && state.status !== 'completed' && (
            <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
              {isExecuting ? (
                <span className="font-medium text-blue-700">{executingStepLabel}</span>
              ) : (
                <span>
                  Next up: <strong className="font-semibold text-slate-900">{activeContestant.name}</strong> ({activeContestant.modelId})
                </span>
              )}
            </div>
          )}
        </section>

        {/* Focal Anchor: Two-Phase Self-Prompt & Judge Stage */}
        <section className="rounded-xl border border-slate-200 bg-white xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                {latestRound
                  ? `Round ${latestRound.roundNumber} Execution · ${latestRound.contestantName}`
                  : 'Two-Phase Self-Prompting Pipeline'}
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {latestRound
                  ? `${latestRound.modelId} · ${latestRound.totalTokens.toLocaleString()} tokens · ${latestRound.totalLatencyMs}ms · Rev r${latestRound.repoRevisionBefore} → r${latestRound.repoRevisionAfter}`
                  : `Target ${state.repo.repoSlug} at revision r${state.repo.revision}`}
              </p>
            </div>

            {latestRound && (
              <div
                data-testid="latest-verdict"
                className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                  latestRound.evaluation.passed ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {latestRound.evaluation.passed ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <XCircle className="h-4 w-4" />
                )}
                <span>
                  {latestRound.evaluation.passed ? 'Committed' : 'Eliminated'} ·{' '}
                  <span className="font-mono tabular-nums">
                    {latestRound.evaluation.score.total}/100
                  </span>
                </span>
              </div>
            )}
          </div>

          {!latestRound ? (
            <div className="divide-y divide-slate-200">
              <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0">
                <div className="p-6">
                  <div className="text-xs font-semibold text-slate-500">01. Meta-Prompt Synthesis</div>
                  <h3 className="mt-1.5 font-display text-sm font-semibold text-slate-900">
                    Analyze & Self-Engineer
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    The active AI inspects the repo snapshot, coherence contract, and rival failure metrics, then writes one self-engineered prompt.
                  </p>
                </div>

                <div className="p-6">
                  <div className="text-xs font-semibold text-slate-500">02. Reinjected Execution</div>
                  <h3 className="mt-1.5 font-display text-sm font-semibold text-slate-900">
                    One-Shot Repo Patch
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    Its own Phase 1 prompt is reinjected back into the same model alongside target files to emit complete, coherent changes.
                  </p>
                </div>

                <div className="p-6">
                  <div className="text-xs font-semibold text-slate-500">03. Elimination Judge</div>
                  <h3 className="mt-1.5 font-display text-sm font-semibold text-slate-900">
                    Commit or Eliminate
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    Hallucinated paths, broken imports, placeholder stubs, and minor or useless edits trigger immediate rollback and elimination.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50/60 px-6 py-4">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-slate-900">
                    Ready for Round 1 · {activeContestant?.name ?? 'Add contestants to begin'}
                  </div>
                  <div className="text-xs text-slate-600">
                    Run one turn at a time or launch the full auto-gauntlet until a single AI survives.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRunTurn}
                  disabled={!activeContestant || isExecuting}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                  <span>Execute First Turn</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {/* Phase 1 Output */}
              <div className="p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Phase 1 · Self-Engineered Prompt Synthesis
                  </h3>
                  <span className="font-mono text-xs tabular-nums text-slate-500">
                    {latestRound.phaseOne.tokensUsed.toLocaleString()} tok · {latestRound.phaseOne.latencyMs}ms
                  </span>
                </div>
                <p className="text-sm text-slate-700">{latestRound.phaseOne.improvementHypothesis}</p>
                <div className="text-xs text-slate-500">
                  Target files:{' '}
                  <span className="font-mono text-slate-800">
                    {latestRound.phaseOne.targetFiles.join(', ') || 'None specified'}
                  </span>
                </div>
                <pre className="max-h-44 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                  {latestRound.phaseOne.selfPrompt || '(Empty self-prompt)'}
                </pre>
              </div>

              {/* Phase 2 Output & Diff */}
              <div className="p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Phase 2 · Reinjected Execution Patch
                  </h3>
                  <span className="font-mono text-xs tabular-nums text-slate-500">
                    {latestRound.phaseTwo.tokensUsed.toLocaleString()} tok · {latestRound.phaseTwo.latencyMs}ms
                  </span>
                </div>
                <div className="text-sm font-medium text-slate-900">
                  {latestRound.phaseTwo.commitTitle}
                </div>
                <p className="text-sm text-slate-600">{latestRound.phaseTwo.summary}</p>
                <DiffViewer
                  diff={latestRound.unifiedDiff}
                  emptyLabel="No valid file changes were produced; repository remained at its previous revision."
                />
              </div>

              {/* Phase 3 Judge Rubric */}
              <div className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Phase 3 · Verification & Elimination Verdict
                  </h3>
                  <span className="font-mono text-xs tabular-nums text-slate-500">
                    +{latestRound.evaluation.substantiveLinesAdded} / -
                    {latestRound.evaluation.substantiveLinesRemoved} substantive lines · Efficiency{' '}
                    {latestRound.evaluation.efficiencyRatio} pts/1k tok
                  </span>
                </div>

                <p
                  className={`text-sm ${
                    latestRound.evaluation.passed ? 'text-emerald-800' : 'text-rose-800'
                  }`}
                >
                  {latestRound.evaluation.reason}
                </p>

                {latestRound.evaluation.flags.length > 0 && (
                  <ul className="space-y-2">
                    {latestRound.evaluation.flags.map((flag, idx) => (
                      <li
                        key={`${flag.code}-${idx}`}
                        className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
                      >
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                        <div>
                          <span className="font-mono font-semibold">{flag.code}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{flag.message}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-5">
                  <div>
                    <div className="text-xs text-slate-500">Impact</div>
                    <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                      {latestRound.evaluation.score.impact}
                      <span className="text-xs font-normal text-slate-400">/35</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Coherence</div>
                    <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                      {latestRound.evaluation.score.coherence}
                      <span className="text-xs font-normal text-slate-400">/25</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Reliability</div>
                    <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                      {latestRound.evaluation.score.reliability}
                      <span className="text-xs font-normal text-slate-400">/20</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Efficiency</div>
                    <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                      {latestRound.evaluation.score.efficiency}
                      <span className="text-xs font-normal text-slate-400">/20</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Total Score</div>
                    <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900">
                      {latestRound.evaluation.score.total}
                      <span className="text-xs font-normal text-slate-400">/100</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
