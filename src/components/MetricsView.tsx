import { buildRoundBriefing } from '../engine/briefing';
import { getActiveContestant, rankContestants } from '../engine/tournament';
import type { TournamentState } from '../types/arena';

interface MetricsViewProps {
  state: TournamentState;
}

export function MetricsView({ state }: MetricsViewProps) {
  const ranked = rankContestants(state.contestants);
  const active = getActiveContestant(state) ?? state.contestants[0];
  const nextBriefing = active ? buildRoundBriefing(state, active) : '';

  const survivors = state.contestants.filter((c) => c.status !== 'eliminated');
  const acceptedRounds = state.rounds.filter((r) => r.evaluation.passed);
  const meanScore =
    state.rounds.length > 0
      ? Math.round(
          state.rounds.reduce((sum, r) => sum + r.evaluation.score.total, 0) / state.rounds.length
        )
      : 0;
  const bestEfficiency = ranked.reduce((max, c) => Math.max(max, c.efficiencyIndex), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Scoring, Efficiency & AI Telemetry
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Every metric below is automatically compiled into the round briefing delivered to the next AI contestant before its attempt.
        </p>
      </div>

      {/* 4-column flat KPI strip */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Survivors Remaining</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {survivors.length}
            <span className="text-sm font-normal text-slate-400">/{state.contestants.length}</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Accepted Upgrades</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {acceptedRounds.length}
            <span className="text-sm font-normal text-slate-400"> / {state.rounds.length} turns</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Mean Round Score</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {meanScore}
            <span className="text-sm font-normal text-slate-400">/100</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Peak Efficiency</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {bestEfficiency.toFixed(2)}
            <span className="text-xs font-normal text-slate-400"> pts/1k tok</span>
          </div>
        </div>
      </section>

      {/* Ranked Leaderboard Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Efficiency & Survival Leaderboard
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">Rank</th>
                <th className="px-5 py-3">Contestant</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Survived</th>
                <th className="px-5 py-3 text-right">Avg Score</th>
                <th className="px-5 py-3 text-right">Efficiency</th>
                <th className="px-5 py-3 text-right">Avg Latency</th>
                <th className="px-5 py-3 text-right">Total Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ranked.map((c, idx) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5 font-mono text-xs font-semibold tabular-nums text-slate-500">
                    #{idx + 1}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="font-mono text-xs text-slate-500">{c.modelId}</div>
                  </td>
                  <td className="px-5 py-3.5 text-xs">
                    <span
                      className={
                        c.status === 'champion'
                          ? 'font-semibold text-emerald-700'
                          : c.status === 'eliminated'
                            ? 'font-medium text-rose-700'
                            : 'text-slate-700'
                      }
                    >
                      {c.status === 'champion'
                        ? 'Champion'
                        : c.status === 'eliminated'
                          ? `Eliminated (R${c.eliminatedRound ?? '?'})`
                          : 'Surviving'}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-800">
                    {c.roundsSurvived}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                    {c.averageScore}/100
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-800">
                    {c.efficiencyIndex.toFixed(2)} pts/1k
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-600">
                    {c.averageLatencyMs > 0 ? `${c.averageLatencyMs}ms` : '—'}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-600">
                    {c.totalTokensUsed.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Next-Round Context Briefing Preview */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Next Round AI Context Briefing
            </h2>
            <p className="text-xs text-slate-500">
              Exact metrics, elimination lessons, and contract invariants sent to {active?.name ?? 'the next AI'} on Round {state.currentRound}.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {nextBriefing.length.toLocaleString()} chars
          </span>
        </div>
        <pre className="max-h-96 overflow-auto bg-slate-50 p-5 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
          {nextBriefing}
        </pre>
      </section>
    </div>
  );
}
