import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type {
  Contestant,
  RepoSnapshot,
  RoundRecord,
  TournamentConfig,
  TournamentState,
} from './src/types/arena';
import { buildPhaseTwoReinjectionPrompt, buildRoundBriefing } from './src/engine/briefing';
import { evaluateTurnProposal } from './src/engine/evaluator';
import { runSandboxTwoPhaseTurn } from './src/engine/sandbox';
import {
  executeLivePhaseOne,
  executeLivePhaseTwo,
  runSemanticAuditWithGemini,
} from './server/aiProviders';
import { getWorkspaceRoot, loadGitHubRepoSnapshot, loadSelfRepoSnapshot } from './server/repoLoader';
import { validateExternalApiUrl, VolatileCredentialVault } from './server/security';

const PORT = Number(process.env.PORT || 3000);
const credentialVault = new VolatileCredentialVault();

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/repo/self', async (_req, res) => {
    try {
      const snapshot = await loadSelfRepoSnapshot(getWorkspaceRoot());
      res.json({ snapshot });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load workspace repository snapshot.',
      });
    }
  });

  app.post('/api/repo/github', async (req, res) => {
    try {
      const { repoSlug, branch, githubToken } = req.body as {
        repoSlug?: string;
        branch?: string;
        githubToken?: string;
      };
      if (!repoSlug || typeof repoSlug !== 'string') {
        res.status(400).json({ error: 'Provide a GitHub repository slug (e.g. owner/repo).' });
        return;
      }

      const snapshot = await loadGitHubRepoSnapshot({
        repoSlug,
        branch: typeof branch === 'string' ? branch : undefined,
        githubToken: typeof githubToken === 'string' ? githubToken : undefined,
      });
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to import GitHub repository.',
      });
    }
  });

  app.post('/api/credentials', (req, res) => {
    try {
      const { contestantId, apiKey } = req.body as { contestantId?: string; apiKey?: string };
      if (!contestantId || typeof contestantId !== 'string') {
        res.status(400).json({ error: 'contestantId is required.' });
        return;
      }
      const status = credentialVault.set(contestantId, typeof apiKey === 'string' ? apiKey : '');
      res.json({ contestantId, ...status });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update credential.',
      });
    }
  });

  app.delete('/api/credentials/:contestantId', (req, res) => {
    const contestantId = req.params.contestantId;
    credentialVault.remove(contestantId);
    res.json({ contestantId, hasServerKey: false, maskedKey: 'Not set (Sandbox ready)' });
  });

  app.post('/api/credentials/validate-url', (req, res) => {
    const { endpointUrl } = req.body as { endpointUrl?: string };
    const result = validateExternalApiUrl(typeof endpointUrl === 'string' ? endpointUrl : '');
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true, normalizedUrl: result.url.toString() });
  });

  app.post('/api/turn/execute', async (req, res) => {
    const startedAt = Date.now();
    try {
      const body = req.body as {
        state?: TournamentState;
        contestant?: Contestant;
        config?: TournamentConfig;
        repo?: RepoSnapshot;
      };

      const state = body.state;
      const contestant = body.contestant;
      if (!state || !contestant || !state.repo) {
        res.status(400).json({ error: 'Invalid turn payload: state, contestant, and repo are required.' });
        return;
      }

      const config = body.config ?? state.config;
      const repo = body.repo ?? state.repo;
      const briefing = buildRoundBriefing(state, contestant);
      const revBefore = repo.revision;

      let phaseOne;
      let phaseTwo;

      if (config.executionMode === 'sandbox') {
        const sandboxOut = runSandboxTwoPhaseTurn(contestant, repo, state.currentRound);
        phaseOne = sandboxOut.phaseOne;
        phaseTwo = sandboxOut.phaseTwo;
      } else {
        const serverKey =
          contestant.protocol === 'builtin-gemini'
            ? process.env.GEMINI_API_KEY
            : credentialVault.get(contestant.id);

        try {
          phaseOne = await executeLivePhaseOne({
            contestant,
            apiKey: serverKey,
            briefing,
          });

          const reinjectedPrompt = buildPhaseTwoReinjectionPrompt(phaseOne, repo);
          phaseTwo = await executeLivePhaseTwo({
            contestant,
            apiKey: serverKey,
            reinjectedPrompt,
          });
        } catch (apiError) {
          const message =
            apiError instanceof Error ? apiError.message : 'Upstream AI API invocation failed.';
          const elapsed = Date.now() - startedAt;

          const failedRecord: RoundRecord = {
            roundNumber: state.currentRound,
            timestamp: new Date().toISOString(),
            contestantId: contestant.id,
            contestantName: contestant.name,
            modelId: contestant.modelId,
            protocol: contestant.protocol,
            executionMode: 'live',
            repoRevisionBefore: revBefore,
            repoRevisionAfter: revBefore,
            briefingSent: briefing,
            phaseOne: phaseOne ?? {
              selfPrompt: '',
              targetFiles: [],
              improvementHypothesis: 'Failed during Phase 1 API call.',
              promptEngineeringStrategy: 'N/A',
              tokensUsed: 0,
              latencyMs: elapsed,
            },
            phaseTwo: {
              commitTitle: 'Execution failed',
              summary: message,
              fileOps: [],
              selfVerificationNotes: 'Aborted on API error.',
              tokensUsed: 0,
              latencyMs: 0,
            },
            unifiedDiff: '',
            evaluation: {
              passed: false,
              verdict: 'eliminated',
              score: { impact: 0, coherence: 0, reliability: 0, efficiency: 0, total: 0 },
              flags: [{ code: 'API_FAILURE', severity: 'fatal', message }],
              reason: `API failure eliminated contestant: ${message}`,
              substantiveLinesAdded: 0,
              substantiveLinesRemoved: 0,
              netFilesTouched: 0,
              efficiencyRatio: 0,
            },
            totalTokens: phaseOne?.tokensUsed ?? 0,
            totalLatencyMs: elapsed,
          };

          res.json({
            roundRecord: failedRecord,
            committedFiles: repo.files,
          });
          return;
        }
      }

      // First run deterministic static/coherence evaluation
      const prelim = evaluateTurnProposal({
        repo,
        phaseOne,
        phaseTwo,
        config,
      });

      // Optionally enrich live runs with a Gemini semantic audit if static gates passed
      let finalEval = prelim;
      if (
        config.executionMode === 'live' &&
        config.enableAiSemanticAudit &&
        prelim.evaluation.passed &&
        prelim.unifiedDiff
      ) {
        const semanticAudit = await runSemanticAuditWithGemini({
          commitTitle: phaseTwo.commitTitle,
          summary: phaseTwo.summary,
          unifiedDiff: prelim.unifiedDiff,
        });
        if (semanticAudit) {
          finalEval = evaluateTurnProposal({
            repo,
            phaseOne,
            phaseTwo,
            config,
            semanticAudit,
          });
        }
      }

      const roundRecord: RoundRecord = {
        roundNumber: state.currentRound,
        timestamp: new Date().toISOString(),
        contestantId: contestant.id,
        contestantName: contestant.name,
        modelId: contestant.modelId,
        protocol: contestant.protocol,
        executionMode: config.executionMode,
        repoRevisionBefore: revBefore,
        repoRevisionAfter: finalEval.evaluation.passed ? revBefore + 1 : revBefore,
        briefingSent: briefing,
        phaseOne,
        phaseTwo,
        unifiedDiff: finalEval.unifiedDiff,
        evaluation: finalEval.evaluation,
        totalTokens: phaseOne.tokensUsed + phaseTwo.tokensUsed,
        totalLatencyMs: phaseOne.latencyMs + phaseTwo.latencyMs,
      };

      res.json({
        roundRecord,
        committedFiles: finalEval.nextFiles,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unexpected orchestrator error.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Crucible server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start Crucible server:', err);
  process.exit(1);
});
