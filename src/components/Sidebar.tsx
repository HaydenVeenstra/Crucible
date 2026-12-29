import {
  Activity,
  FolderGit2,
  History,
  Swords,
  Users,
  X,
} from 'lucide-react';
import type { TournamentState } from '../types/arena';

export type WorkspaceTab = 'arena' | 'contestants' | 'repository' | 'metrics' | 'history';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  state: TournamentState;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: typeof Swords }> = [
  { id: 'arena', label: 'Arena', icon: Swords },
  { id: 'contestants', label: 'Contestants', icon: Users },
  { id: 'repository', label: 'Repository', icon: FolderGit2 },
  { id: 'metrics', label: 'Metrics', icon: Activity },
  { id: 'history', label: 'History', icon: History },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  state,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const survivingCount = state.contestants.filter(
    (c) => c.status === 'surviving' || c.status === 'champion'
  ).length;

  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex h-16 items-center justify-between border-b border-slate-200 px-6">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Crucible
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Workspace navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 px-5 py-4 text-xs text-slate-600">
        <div className="truncate font-mono font-medium text-slate-900" title={state.repo.repoSlug}>
          {state.repo.repoSlug}
        </div>
        <div className="mt-1.5 flex items-center gap-2 font-mono tabular-nums text-slate-500">
          <span>Rev r{state.repo.revision}</span>
          <span aria-hidden="true">·</span>
          <span>
            {survivingCount}/{state.contestants.length} alive
          </span>
        </div>
        <div className="mt-1 text-slate-500">
          {state.config.executionMode === 'live' ? 'Live API mode' : 'Sandbox simulation'}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="w-64 max-w-[80vw]">{navContent}</div>
          <button
            type="button"
            className="flex-1 bg-slate-950/40"
            onClick={onCloseMobile}
            aria-label="Dismiss navigation backdrop"
          />
        </div>
      )}
    </>
  );
}
