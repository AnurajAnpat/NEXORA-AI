import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Cloud,
  Database,
  FileSearch,
  HardDrive,
  Laptop,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Settings,
  TerminalSquare,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ConversationThread,
  DashboardPage,
  MemoryRecord,
  NexusTask,
  OperatingMode,
  SystemStatusResponse,
} from '../shared/types';
import { formatIrysStateLabel, getIrysStateColor } from './StatusText';

interface NavItem {
  id: DashboardPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'workspace', label: 'AI Workspace', icon: TerminalSquare },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'research', label: 'Research & Analysis', icon: FileSearch },
  { id: 'memory', label: 'Memory Centre', icon: Database },
  { id: 'evaluation', label: 'Evaluation & History', icon: Activity },
  { id: 'settings', label: 'Settings & Integrations', icon: Settings },
];

const PAGE_TITLES: Record<DashboardPage, string> = {
  overview: 'System Intelligence',
  workspace: 'AI Workspace',
  agents: 'Agent Management',
  research: 'Research & Analysis',
  memory: 'Memory Centre',
  evaluation: 'Evaluation & Activity History',
  settings: 'Settings & Integrations',
};

interface LayoutShellProps {
  activePage: DashboardPage;
  onNavigate: (page: DashboardPage) => void;
  systemStatus: SystemStatusResponse | null;
  operatingMode: OperatingMode;
  onToggleMode?: (mode: OperatingMode) => void;
  isOnline?: boolean;
  isDesktop?: boolean;
  tasks?: NexusTask[];
  memories?: MemoryRecord[];
  conversations?: ConversationThread[];
  onSelectTaskJump?: (taskId: string) => void;
  onSelectConversationJump?: (conversationId: string) => void;
  userDisplayName?: string | null;
  isSignedIn?: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
  sseConnected?: boolean;
  children: React.ReactNode;
}

export const LayoutShell: React.FC<LayoutShellProps> = ({
  activePage,
  onNavigate,
  systemStatus,
  operatingMode,
  onToggleMode,
  isOnline = true,
  isDesktop = false,
  tasks = [],
  memories = [],
  conversations = [],
  onSelectTaskJump,
  onSelectConversationJump,
  userDisplayName,
  isSignedIn,
  onSignIn,
  onSignOut,
  sseConnected,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const handleSelectPage = (page: DashboardPage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return { tasks: [], memories: [], conversations: [] };
    return {
      tasks: tasks
        .filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.prompt.toLowerCase().includes(q) ||
            t.id.toLowerCase().includes(q),
        )
        .slice(0, 4),
      memories: memories
        .filter(
          (m) =>
            m.title.toLowerCase().includes(q) ||
            m.content.toLowerCase().includes(q) ||
            m.tags.some((tag) => tag.toLowerCase().includes(q)),
        )
        .slice(0, 4),
      conversations: conversations
        .filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.messages.some((m) => m.content.toLowerCase().includes(q)),
        )
        .slice(0, 3),
    };
  }, [globalQuery, tasks, memories, conversations]);

  const hasSearchMatches =
    searchResults.tasks.length > 0 ||
    searchResults.memories.length > 0 ||
    searchResults.conversations.length > 0;

  const irysState = systemStatus?.irys.connectionState;
  const persistentActive = Boolean(
    operatingMode === 'cloud' && isSignedIn && systemStatus?.storage.persistent,
  );

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#0B0B0E] border-r border-zinc-800/80 px-4 py-6 overflow-y-auto">
      <div className="space-y-6">
        <div className="px-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-base font-bold tracking-tight text-zinc-100 whitespace-nowrap">
              MYRA NEXUS <span className="text-red-500">×</span> IRYS
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            Persistent Intelligence Platform
          </p>
        </div>

        {/* Operating Mode Segmented Control */}
        {onToggleMode && (
          <div className="px-1">
            <div
              role="group"
              aria-label="Operating Mode"
              className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#09090B] border border-zinc-800/80"
            >
              <button
                type="button"
                onClick={() => onToggleMode('local')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  operatingMode === 'local'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Laptop className="h-3.5 w-3.5 shrink-0" />
                <span>Local Mode</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleMode('cloud')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  operatingMode === 'cloud'
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Cloud className="h-3.5 w-3.5 shrink-0" />
                <span>Cloud Mode</span>
              </button>
            </div>
          </div>
        )}

        <nav aria-label="Primary Navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPage(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                  isActive
                    ? 'bg-zinc-900 text-white border border-zinc-800'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/50 border border-transparent'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-red-500' : 'text-zinc-500'
                  }`}
                />
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Recent Activity Quick-Jump */}
        {tasks.length > 0 && (
          <div className="px-2 space-y-2 pt-2 border-t border-zinc-800/70">
            <p className="text-xs font-medium text-zinc-500">Recent Tasks</p>
            <div className="space-y-1">
              {tasks.slice(0, 3).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (onSelectTaskJump) {
                      onSelectTaskJump(t.id);
                    } else {
                      handleSelectPage('workspace');
                    }
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-md text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/60 transition-colors truncate block"
                  title={t.title}
                >
                  {t.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-zinc-800/80 pt-4 px-2 space-y-2 text-xs text-zinc-500 mt-6">
        <div className="flex items-center justify-between">
          <span>Runtime</span>
          <span className="text-zinc-300 font-medium">
            {isDesktop ? 'Desktop (Tauri)' : 'Web App'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Gemini Server</span>
          <span
            className={
              systemStatus?.gemini.configured
                ? 'text-emerald-400 font-medium'
                : 'text-amber-400 font-medium'
            }
          >
            {systemStatus?.gemini.configured ? 'Configured' : 'Key Missing'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Storage</span>
          <span
            className={
              operatingMode === 'local'
                ? 'text-amber-400 font-medium'
                : persistentActive
                  ? 'text-emerald-400 font-medium'
                  : 'text-amber-400 font-medium'
            }
          >
            {operatingMode === 'local'
              ? 'Local Vault'
              : persistentActive
                ? 'Firestore'
                : 'Dev Session'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Live Stream</span>
          <span
            className={
              sseConnected ? 'text-emerald-400 font-medium' : 'text-zinc-400'
            }
          >
            {sseConnected ? 'SSE Active' : 'Polling Fallback'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Irys SDK</span>
          <span className={`font-medium ${getIrysStateColor(irysState)}`}>
            {formatIrysStateLabel(irysState)}
          </span>
        </div>
        {isSignedIn && userDisplayName && onSignOut ? (
          <div className="pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-2">
            <span className="truncate text-zinc-300">{userDisplayName}</span>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-white shrink-0 whitespace-nowrap"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          onSignIn && (
            <div className="pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-2">
              <span className="truncate text-amber-300">Dev Preview</span>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 font-medium shrink-0 whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-4 p-2 text-zinc-400 hover:text-white rounded-md"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[#09090B]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 sm:px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-zinc-400 hover:text-white rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-zinc-500 whitespace-nowrap">
                MYRA NEXUS
              </span>
              <span className="hidden sm:inline text-zinc-700" aria-hidden="true">
                /
              </span>
              <h1 className="font-display text-sm sm:text-base font-semibold text-zinc-100 truncate">
                {PAGE_TITLES[activePage]}
              </h1>
            </div>
          </div>

          {/* Global Search across Tasks, Memories, Conversations */}
          <div className="relative hidden md:block flex-1 max-w-md">
            <Search className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Global workspace search"
              value={globalQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => {
                window.setTimeout(() => setSearchFocused(false), 180);
              }}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Search tasks, memories, conversations..."
              className="w-full rounded-lg bg-[#111114] border border-zinc-800 pl-9 pr-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
            {searchFocused && globalQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-10 rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-3 space-y-3 z-50 max-h-96 overflow-y-auto">
                {!hasSearchMatches ? (
                  <p className="text-xs text-zinc-500 py-2 text-center">
                    No matching tasks, memories, or conversations.
                  </p>
                ) : (
                  <>
                    {searchResults.tasks.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-zinc-500 px-2">
                          Tasks
                        </p>
                        {searchResults.tasks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onMouseDown={() => {
                              setGlobalQuery('');
                              onSelectTaskJump?.(t.id);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 rounded-md text-left"
                          >
                            <span className="truncate">{t.title}</span>
                            <span className="font-mono text-zinc-500 shrink-0">
                              {t.status}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.memories.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-zinc-500 px-2">
                          Memories
                        </p>
                        {searchResults.memories.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onMouseDown={() => {
                              setGlobalQuery('');
                              handleSelectPage('memory');
                            }}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 rounded-md text-left"
                          >
                            <span className="truncate">{m.title}</span>
                            <span className="text-zinc-500 shrink-0">
                              {m.category}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.conversations.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-zinc-500 px-2">
                          Conversations
                        </p>
                        {searchResults.conversations.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseDown={() => {
                              setGlobalQuery('');
                              onSelectConversationJump?.(c.id);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 rounded-md text-left"
                          >
                            <span className="inline-flex items-center gap-1.5 truncate">
                              <MessageSquare className="h-3.5 w-3.5 text-red-400 shrink-0" />
                              <span className="truncate">{c.title}</span>
                            </span>
                            <span className="font-mono text-zinc-500 shrink-0 tabular-nums">
                              {c.messages.length} msgs
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectPage('workspace')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090B]"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>New Orchestration</span>
            </button>
          </div>
        </header>

        {!isOnline && (
          <div
            role="status"
            className="bg-amber-950/60 border-b border-amber-500/40 px-4 sm:px-8 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-200"
          >
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                Offline network detected. Cloud Gemini orchestration, Firestore
                sync, and Irys uploads are paused until connectivity resumes.
              </span>
            </div>
            {operatingMode !== 'local' && onToggleMode && (
              <button
                type="button"
                onClick={() => onToggleMode('local')}
                className="px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 whitespace-nowrap"
              >
                Switch to Local Mode
              </button>
            )}
          </div>
        )}

        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
