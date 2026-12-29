import { useState, type FormEvent } from 'react';
import { Download, FileCode2, GitBranch, RefreshCw } from 'lucide-react';
import type { RepoSnapshot } from '../types/arena';
import { DiffViewer } from './DiffViewer';

interface RepositoryViewProps {
  repo: RepoSnapshot;
  isLoadingRepo: boolean;
  repoError: string | null;
  onLoadSelfRepo: () => Promise<void>;
  onImportGitHub: (input: {
    repoSlug: string;
    branch: string;
    githubToken: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export function RepositoryView({
  repo,
  isLoadingRepo,
  repoError,
  onLoadSelfRepo,
  onImportGitHub,
}: RepositoryViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>(
    repo.files.find((f) => f.path === 'REPO_CONTRACT.md')?.path ?? repo.files[0]?.path ?? ''
  );
  const [repoSlug, setRepoSlug] = useState('');
  const [branch, setBranch] = useState('');
  const [githubToken, setGithubToken] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const activeFile =
    repo.files.find((f) => f.path === selectedPath) ?? repo.files[0] ?? null;

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    setImportError(null);
    if (!repoSlug.trim()) {
      setImportError('Enter a GitHub repository (e.g. owner/repo or https://github.com/owner/repo).');
      return;
    }

    setImporting(true);
    try {
      const res = await onImportGitHub({
        repoSlug: repoSlug.trim(),
        branch: branch.trim(),
        githubToken: githubToken.trim(),
      });
      if (!res.ok) {
        setImportError(res.error ?? 'Failed to import repository.');
        return;
      }
      setGithubToken('');
    } finally {
      setImporting(false);
    }
  };

  const handleExportPatch = () => {
    const patchBody =
      repo.history.length > 0
        ? repo.history
            .map(
              (rev) =>
                `# Revision r${rev.revision} | Author: ${rev.authorName} | ${rev.timestamp}\n# ${rev.summary}\n${rev.unifiedDiff}`
            )
            .join('\n\n')
        : `# No AI commits applied yet for ${repo.repoSlug} (r0)`;

    const blob = new Blob([patchBody], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${repo.repoSlug.replace('/', '-')}-r${repo.revision}.patch`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Target Repository & Coherence Contract
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Run self-improvement turns against this Crucible repository or import any GitHub codebase as the gauntlet target.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onLoadSelfRepo}
            disabled={isLoadingRepo}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingRepo ? 'animate-spin' : ''}`} />
            <span>Target Self Repo</span>
          </button>
          <button
            type="button"
            onClick={handleExportPatch}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Patch Bundle</span>
          </button>
        </div>
      </div>

      {/* GitHub Import Bar */}
      <form
        onSubmit={handleImport}
        noValidate
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Import GitHub Repository
          </h2>
          <span className="font-mono text-xs text-slate-500">
            Active: {repo.repoSlug} ({repo.branch} · r{repo.revision})
          </span>
        </div>

        {(importError || repoError) && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800">
            {importError ?? repoError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-5">
            <label htmlFor="github-slug" className="sr-only">
              GitHub repository owner/repo
            </label>
            <input
              id="github-slug"
              type="text"
              value={repoSlug}
              onChange={(e) => setRepoSlug(e.target.value)}
              placeholder="owner/repo or https://github.com/owner/repo"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="github-branch" className="sr-only">
              Branch (optional)
            </label>
            <input
              id="github-branch"
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="Branch (default)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="github-token" className="sr-only">
              Optional GitHub Token
            </label>
            <input
              id="github-token"
              type="password"
              autoComplete="off"
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
              placeholder="Optional token (private repos)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={importing}
              className="w-full rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              {importing ? 'Fetching...' : 'Load Repo'}
            </button>
          </div>
        </div>
      </form>

      {/* Explorer Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="rounded-xl border border-slate-200 bg-white lg:col-span-4">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold text-slate-600 font-mono tabular-nums">
            Tracked Files ({repo.files.length})
          </div>
          <ul className="max-h-[30rem] divide-y divide-slate-100 overflow-y-auto">
            {repo.files.map((file) => {
              const selected = activeFile?.path === file.path;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition-colors ${
                      selected
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2 font-mono">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-75" />
                      <span className="truncate">{file.path}</span>
                    </span>
                    <span
                      className={`shrink-0 font-mono tabular-nums ${
                        selected ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {(file.sizeBytes / 1024).toFixed(1)}k
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <span className="font-mono text-xs font-semibold text-slate-900">
              {activeFile?.path ?? 'No file selected'}
            </span>
            {activeFile && (
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {activeFile.language} · {activeFile.content.split('\n').length} lines
              </span>
            )}
          </div>
          <pre className="max-h-[30rem] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
            {activeFile?.content ?? 'Load a repository to inspect its source files.'}
          </pre>
        </section>
      </div>

      {/* Accepted Revision Timeline */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-slate-500" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Accepted Revision Timeline
            </h2>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {repo.history.length} accepted commit{repo.history.length === 1 ? '' : 's'}
          </span>
        </div>

        {repo.history.length === 0 ? (
          <div className="px-5 py-8 text-sm text-slate-500">
            No revisions committed yet. Accepted AI turns from the Arena appear here with full unified patches ready for export.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {[...repo.history].reverse().map((rev) => (
              <div key={rev.revision} className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-blue-700">
                      Rev r{rev.revision}
                    </span>
                    <span aria-hidden="true" className="mx-2 text-slate-300">
                      ·
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{rev.summary}</span>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-slate-500">
                    {rev.authorName} · +{rev.linesAdded}/-{rev.linesRemoved} substantive lines
                  </div>
                </div>
                <DiffViewer diff={rev.unifiedDiff} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
