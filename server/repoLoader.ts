import fs from 'node:fs/promises';
import path from 'node:path';
import type { RepoFile, RepoSnapshot } from '../src/types/arena';
import { resolveConfinedPath, validateGitHubSlug } from './security';

const SELF_REPO_MANIFEST_PATHS = [
  'REPO_CONTRACT.md',
  'package.json',
  'src/types/arena.ts',
  'src/engine/diff.ts',
  'src/engine/evaluator.ts',
  'src/engine/briefing.ts',
  'src/engine/tournament.ts',
  'src/engine/sandbox.ts',
  'server/security.ts',
  'server/aiProviders.ts',
  'server/repoLoader.ts',
  'server.ts',
];

const SOURCE_EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|py|go|rs|java|kt|cs|cpp|c|h|md|json|yaml|yml|toml|css|html)$/i;

function inferLanguage(filePath: string): string {
  if (filePath.endsWith('.tsx')) return 'tsx';
  if (filePath.endsWith('.ts')) return 'typescript';
  if (filePath.endsWith('.jsx')) return 'jsx';
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return 'javascript';
  if (filePath.endsWith('.py')) return 'python';
  if (filePath.endsWith('.go')) return 'go';
  if (filePath.endsWith('.rs')) return 'rust';
  if (filePath.endsWith('.json')) return 'json';
  if (filePath.endsWith('.md')) return 'markdown';
  if (filePath.endsWith('.css')) return 'css';
  if (filePath.endsWith('.html')) return 'html';
  return 'text';
}

/**
 * Loads a read-only snapshot of Crucible's own foundational files so AIs can run
 * self-improvement turns against this repository directly.
 */
export async function loadSelfRepoSnapshot(rootDir: string): Promise<RepoSnapshot> {
  const files: RepoFile[] = [];

  for (const relPath of SELF_REPO_MANIFEST_PATHS) {
    const safeAbs = resolveConfinedPath(rootDir, relPath);
    if (!safeAbs) continue;

    try {
      const content = await fs.readFile(safeAbs, 'utf-8');
      files.push({
        path: relPath,
        content,
        language: inferLanguage(relPath),
        sizeBytes: Buffer.byteLength(content, 'utf-8'),
      });
    } catch {
      // Skip optional files not yet present
    }
  }

  return {
    sourceType: 'self',
    repoSlug: 'self/crucible-orchestrator',
    branch: 'main',
    revision: 0,
    files,
    history: [],
  };
}

/**
 * Imports a real GitHub repository via GitHub's official REST API (fixed host allowlist).
 * Caps fetched files to keep context windows focused and responsive.
 */
export async function loadGitHubRepoSnapshot(params: {
  repoSlug: string;
  branch?: string;
  githubToken?: string;
}): Promise<RepoSnapshot> {
  const slugCheck = validateGitHubSlug(params.repoSlug);
  if (!slugCheck.ok) {
    throw new Error(slugCheck.error);
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'crucible-ai-orchestrator',
  };
  if (params.githubToken?.trim()) {
    headers.Authorization = `Bearer ${params.githubToken.trim()}`;
  }

  // 1. Fetch repository metadata to resolve default branch
  const metaRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(slugCheck.owner)}/${encodeURIComponent(slugCheck.repo)}`,
    { headers }
  );

  if (!metaRes.ok) {
    if (metaRes.status === 404) {
      throw new Error(`Repository "${slugCheck.slug}" not found or private (provide a GitHub token for private repos).`);
    }
    if (metaRes.status === 403) {
      throw new Error('GitHub API rate limit exceeded. Provide a GitHub token or try again shortly.');
    }
    throw new Error(`GitHub API returned HTTP ${metaRes.status}.`);
  }

  const meta = (await metaRes.json()) as { default_branch?: string };
  const branch = params.branch?.trim() || meta.default_branch || 'main';

  // 2. Fetch recursive git tree
  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(slugCheck.owner)}/${encodeURIComponent(slugCheck.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers }
  );

  if (!treeRes.ok) {
    throw new Error(`Unable to read branch "${branch}" for "${slugCheck.slug}" (HTTP ${treeRes.status}).`);
  }

  const treeData = (await treeRes.json()) as {
    tree?: Array<{ path?: string; type?: string; size?: number; url?: string }>;
  };

  const candidates = (treeData.tree ?? [])
    .filter((entry) => {
      if (entry.type !== 'blob' || !entry.path) return false;
      if ((entry.size ?? 0) > 36_000) return false;
      if (entry.path.includes('node_modules/') || entry.path.includes('dist/') || entry.path.includes('lock')) {
        return false;
      }
      return SOURCE_EXTENSIONS.test(entry.path);
    })
    // Prioritize contract, README, package manifests, and src/ files
    .sort((a, b) => {
      const scorePath = (p: string) => {
        if (p === 'REPO_CONTRACT.md') return 0;
        if (/^readme\.md$/i.test(p)) return 1;
        if (p === 'package.json' || p === 'Cargo.toml' || p === 'pyproject.toml') return 2;
        if (p.startsWith('src/')) return 3;
        return 4;
      };
      return scorePath(a.path ?? '') - scorePath(b.path ?? '') || (a.path ?? '').localeCompare(b.path ?? '');
    })
    .slice(0, 14);

  const files: RepoFile[] = [];

  for (const item of candidates) {
    if (!item.path) continue;
    const encodedPath = item.path
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    const contentRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(slugCheck.owner)}/${encodeURIComponent(slugCheck.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
      { headers }
    );

    if (!contentRes.ok) continue;

    const blob = (await contentRes.json()) as { content?: string; encoding?: string };
    if (!blob.content || blob.encoding !== 'base64') continue;

    const decoded = Buffer.from(blob.content, 'base64').toString('utf-8');
    files.push({
      path: item.path,
      content: decoded,
      language: inferLanguage(item.path),
      sizeBytes: Buffer.byteLength(decoded, 'utf-8'),
    });
  }

  if (files.length === 0) {
    throw new Error(`No readable source files found in "${slugCheck.slug}" on branch "${branch}".`);
  }

  return {
    sourceType: 'github',
    repoSlug: slugCheck.slug,
    branch,
    revision: 0,
    files,
    history: [],
  };
}

export function getWorkspaceRoot(): string {
  return path.resolve(process.cwd());
}
