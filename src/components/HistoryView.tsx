import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Search, XCircle } from 'lucide-react';
import type { RoundRecord } from '../types/arena';
import { DiffViewer } from './DiffViewer';

interface HistoryViewProps {
  rounds: RoundRecord[];
}

export function HistoryView({ rounds }: HistoryViewProps) {
  const [filter, setFilter] = useState<'all' | 'accepted' | 'eliminated'>('all');
  const [query, setQuery] = useState('');
  const [expandedRound, setExpandedRound] = useState<number | null>(
    rounds.length > 0 ? rounds[rounds.length - 1].roundNumber : null
  );

  const filtered = [...rounds]
    .reverse()
    .filter((r) => {
      if (filter === 'accepted' && !r.evaluation.passed) return false;
      if (filter === 'eliminated' && r.evaluation.passed) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          r.contestantName.toLowerCase().includes(q) ||
          r.modelId.toLowerCase().includes(q) ||
          r.phaseTwo.commitTitle.toLowerCase().includes(q) ||
          r.evaluation.reason.toLowerCase().includes(q)
        );
      }
      return true;
    });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Round Audit History
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Complete trace of every Phase 1 self-engineered prompt, Phase 2 reinjected patch, and elimination ruling.
        </p>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center rounded-lg bg-slate-100 p-1 self-start" role="group" aria-label="Filter rounds">
          {(['all', 'accepted', 'eliminated'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                filter === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search round history"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contestant, commit, or reason..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
          {rounds.length === 0
            ? 'No rounds executed yet. Launch a turn in the Arena to build an audit trail.'
            : 'No rounds match your current filter.'}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {filtered.map((round) => {
            const isOpen = expandedRound === round.roundNumber;
            return (
              <div key={round.roundNumber}>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedRound(isOpen ? null : round.roundNumber)
                  }
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-50/80"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono text-xs font-semibold text-slate-500">
                          Round {round.roundNumber}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {round.contestantName}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="truncate text-slate-600">
                          {round.phaseTwo.commitTitle}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
                        {round.modelId} · {round.totalTokens.toLocaleString()} tok · {round.totalLatencyMs}ms · Rev r{round.repoRevisionBefore} → r{round.repoRevisionAfter}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`inline-flex shrink-0 items-center gap-1.5 font-mono text-xs font-semibold tabular-nums ${
                      round.evaluation.passed ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {round.evaluation.passed ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <XCircle className="h-4 w-4" />
                    )}
                    <span>
                      {round.evaluation.passed ? 'Accepted' : 'Eliminated'} ·{' '}
                      {round.evaluation.score.total}/100
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-slate-100 bg-slate-50/50 px-6 py-5 space-y-5">
                    <div className="text-sm text-slate-700">
                      <span className="font-semibold text-slate-900">Verdict: </span>
                      {round.evaluation.reason}
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Phase 1 · Self-Engineered Prompt (Reinjected into Phase 2)
                      </div>
                      <pre className="max-h-48 overflow-auto rounded-lg border border-slate-200 bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                        {round.phaseOne.selfPrompt || '(No self-prompt emitted)'}
                      </pre>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Phase 2 · Resulting Unified Patch
                      </div>
                      <DiffViewer diff={round.unifiedDiff} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
