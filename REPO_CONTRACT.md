# Crucible Self-Improvement Repository Contract

This repository is the foundational seed for **Crucible**, a self-improving AI elimination arena. Every AI contestant operating on this repository must read and preserve the architectural invariants below so the application remains coherent across consecutive single-attempt improvements.

## 1. Two-Phase Self-Prompting Protocol

Every surviving contestant receives exactly one attempt per round, executed in two isolated steps:

1. **Phase 1 — Analysis & Meta-Prompt Synthesis**
   - The AI receives the current repository snapshot, this contract, and the full tournament metrics briefing (scores, token efficiency, latency, and exact elimination causes of previous rivals).
   - The AI outputs a single `selfPrompt` containing both:
     - Its concrete architectural upgrade plan, and
     - Its own prompt-engineering instructions (output schema, invariants, anti-hallucination constraints).
2. **Phase 2 — Reinjected Execution**
   - The orchestrator injects the AI's own Phase 1 `selfPrompt` back into the same model alongside the target files.
   - The AI produces a structured patch (`fileOps`) modifying, creating, or deleting files in one shot.

## 2. Elimination Criteria (Strict Gates)

A contestant is immediately eliminated and its patch is rolled back if any of the following occur:

- **Hallucination**: Modifying or deleting non-existent file paths, importing broken relative modules, or emitting truncated placeholder code (`TODO`, `...existing code...`, unclosed syntax).
- **Minor or Useless Change**: Whitespace-only, comment-only, formatting-only, renaming-only, or trivial patches below the minimum substantive delta threshold.
- **Coherence Violation**: Breaking exported contracts in `src/types/arena.ts`, removing core engine gates in `src/engine/`, or violating server-side credential isolation in `server/`.
- **Insufficient Score**: Failing to meet the round survival score threshold across Impact (35), Coherence (25), Reliability (20), and Efficiency (20).

## 3. Core Module Boundaries

- `src/types/arena.ts` — Shared immutable contract types between UI, engine, and server.
- `src/engine/diff.ts` — Unified diff generation and substantive line delta analysis.
- `src/engine/evaluator.ts` — Deterministic anti-hallucination, anti-triviality, coherence, and efficiency scorer.
- `src/engine/briefing.ts` — Round telemetry briefing composer and Phase 2 self-prompt reinjector.
- `src/engine/tournament.ts` — Elimination state machine, turn rotation, rollback, and champion resolution.
- `server/security.ts` — Outbound URL SSRF protections, GitHub slug validation, and path confinement.
- `server/aiProviders.ts` — Server-side multi-provider AI execution adapters (Built-in Gemini, OpenAI-compatible, Anthropic, Custom).
- `server/repoLoader.ts` — Read-only self-repo snapshot loader and GitHub API repository fetcher.

## 4. Coherence Invariants for Future Iterations

1. **Pure Engine Separation**: Keep scoring, diffing, briefing, and tournament state transitions pure and unit-tested under `src/engine/`.
2. **Credential Isolation**: Never store external API keys in browser storage or client bundles; keep all AI provider calls server-side.
3. **Deterministic Auditability**: Every accepted or rejected turn must record its Phase 1 self-prompt, Phase 2 unified diff, numeric rubric breakdown, and token/latency efficiency metrics.
4. **Backward-Compatible Evolution**: When adding new metrics or evaluation heuristics, preserve existing `JudgeEvaluation` and `RoundRecord` field semantics.
