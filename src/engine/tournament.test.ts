import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTurnResult,
  createDefaultContestants,
  DEFAULT_TOURNAMENT_CONFIG,
  getActiveContestant,
} from './tournament';
import { buildRoundBriefing } from './briefing';
import { evaluateTurnProposal } from './evaluator';
import { runSandboxTwoPhaseTurn } from './sandbox';
import type { RepoSnapshot, RoundRecord, TournamentState } from '../types/arena';

function createSampleState(): TournamentState {
  const repo: RepoSnapshot = {
    sourceType: 'self',
    repoSlug: 'self/crucible-orchestrator',
    branch: 'main',
    revision: 0,
    history: [],
    files: [
      {
        path: 'REPO_CONTRACT.md',
        language: 'markdown',
        sizeBytes: 120,
        content: '# Crucible Contract\nMaintain coherent exports.',
      },
      {
        path: 'src/engine/diff.ts',
        language: 'typescript',
        sizeBytes: 140,
        content: 'export function countLines(text: string): number {\n  return text.split("\\n").length;\n}\n',
      },
      {
        path: 'src/engine/briefing.ts',
        language: 'typescript',
        sizeBytes: 140,
        content: 'export function formatHeader(round: number): string {\n  return `Round ${round}`;\n}\n',
      },
    ],
  };

  return {
    status: 'idle',
    currentRound: 1,
    activeTurnIndex: 0,
    championId: null,
    config: DEFAULT_TOURNAMENT_CONFIG,
    contestants: createDefaultContestants(true),
    repo,
    rounds: [],
  };
}

test('full elimination gauntlet rotates turns, rolls back failures, and crowns last survivor', () => {
  let state = createSampleState();
  let safetyCounter = 0;

  while (state.status !== 'completed' && safetyCounter < 12) {
    safetyCounter++;
    const active = getActiveContestant(state);
    assert.ok(active, 'Expected an active surviving contestant');

    const briefing = buildRoundBriefing(state, active);
    assert.ok(briefing.includes(`CRUCIBLE ROUND ${state.currentRound} BRIEFING`));
    assert.ok(briefing.includes(active.name));

    const { phaseOne, phaseTwo } = runSandboxTwoPhaseTurn(active, state.repo, state.currentRound);
    const { evaluation, nextFiles, unifiedDiff } = evaluateTurnProposal({
      repo: state.repo,
      phaseOne,
      phaseTwo,
      config: state.config,
    });

    const revBefore = state.repo.revision;
    const record: RoundRecord = {
      roundNumber: state.currentRound,
      timestamp: new Date().toISOString(),
      contestantId: active.id,
      contestantName: active.name,
      modelId: active.modelId,
      protocol: active.protocol,
      executionMode: 'sandbox',
      repoRevisionBefore: revBefore,
      repoRevisionAfter: evaluation.passed ? revBefore + 1 : revBefore,
      briefingSent: briefing,
      phaseOne,
      phaseTwo,
      unifiedDiff,
      evaluation,
      totalTokens: phaseOne.tokensUsed + phaseTwo.tokensUsed,
      totalLatencyMs: phaseOne.latencyMs + phaseTwo.latencyMs,
    };

    state = applyTurnResult(state, record, nextFiles);

    if (evaluation.passed) {
      assert.equal(state.repo.revision, revBefore + 1);
    } else {
      assert.equal(state.repo.revision, revBefore);
    }
  }

  assert.equal(state.status, 'completed');
  assert.ok(state.championId, 'Expected a champion to be crowned when one survivor remains');
  const champions = state.contestants.filter((c) => c.status === 'champion');
  const eliminated = state.contestants.filter((c) => c.status === 'eliminated');
  assert.equal(champions.length, 1);
  assert.equal(eliminated.length, 3);
  assert.ok(state.repo.revision >= 2, 'Expected accepted upgrades to advance repository revisions');
});
