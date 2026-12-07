import { ROLE_LABELS } from '@nexus/shared';
import { useMutation } from '@tanstack/react-query';
import {
  BarChart3,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Scale,
  Settings,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useSession } from '../../features/auth/session';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { Select } from '../ui/Field';
import { useToast } from '../ui/Toast';
import { Logo } from './Logo';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

function useNavItems(): NavItem[] {
  const { can } = useSession();
  return [
    { to: '/', label: 'Dashboard', icon: <LayoutDashboard className="size-4" aria-hidden />, end: true },
    { to: '/reports', label: 'Reports', icon: <FileSpreadsheet className="size-4" aria-hidden /> },
    ...(can('recordSales')
      ? [{ to: '/sales/new', label: 'Record sale', icon: <Receipt className="size-4" aria-hidden /> }]
      : []),
    { to: '/expenses', label: 'Expenses', icon: <Wallet className="size-4" aria-hidden /> },
    { to: '/profit-loss', label: 'Profit & Loss', icon: <Scale className="size-4" aria-hidden /> },
    ...(can('importData')
      ? [{ to: '/imports', label: 'Import data', icon: <Upload className="size-4" aria-hidden /> }]
      : []),
    { to: '/settings', label: 'Settings', icon: <Settings className="size-4" aria-hidden /> },
  ];
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const items = useNavItems();
  return (
    <nav aria-label="Main" className="space-y-0.5">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
              isActive ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
            )
          }
        >
          {item.icon}
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

function WorkspaceSwitcher({ className }: { className?: string }) {
  const { session, workspace, selectWorkspace } = useSession();
  const navigate = useNavigate();
  const workspaces = session?.workspaces ?? [];
  if (!workspace) return null;
  if (workspaces.length < 2) {
    return (
      <div className={cn('min-w-0', className)}>
        <p className="truncate text-sm font-semibold text-ink">{workspace.name}</p>
      </div>
    );
  }
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor="workspace-switcher" className="sr-only">
        Workspace
      </label>
      <Select
        id="workspace-switcher"
        value={workspace.id}
        onChange={(e) => {
          selectWorkspace(e.target.value);
          navigate('/');
        }}
        className="h-8 max-w-[16rem] font-semibold"
      >
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </Select>
    </div>
  );
}

function UserMenu() {
  const { session, workspace, setSession } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const signOut = useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST', unscoped: true }),
    onSuccess: () => {
      setSession(null);
      navigate('/login', { replace: true });
    },
    onError: () => toast.error('Sign out failed. Please try again.'),
  });
  if (!session) return null;
  const initials = session.user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-canvas"
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-ink text-xs font-semibold text-white">
          {initials}
        </span>
        <span className="hidden text-left sm:block">
          <span className="block max-w-[10rem] truncate text-sm font-medium text-ink">{session.user.name}</span>
          {workspace ? <span className="block text-xs text-ink-subtle">{ROLE_LABELS[workspace.role]}</span> : null}
        </span>
      </button>
      {open ? (
        <>
          <button
            type="button"
            className="fixed inset-0 z-30 cursor-default"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />
          <div
            role="menu"
            className="absolute right-0 z-40 mt-2 w-56 rounded-lg border border-line bg-surface p-1 shadow-pop"
          >
            <div className="px-3 py-2">
              <p className="truncate text-sm font-medium text-ink">{session.user.name}</p>
              <p className="truncate text-xs text-ink-subtle">{session.user.email}</p>
            </div>
            <div className="my-1 h-px bg-line" />
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/settings');
              }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-ink hover:bg-canvas"
            >
              <Settings className="size-4" aria-hidden /> Settings
            </button>
            <button
              role="menuitem"
              type="button"
              onClick={() => signOut.mutate()}
              disabled={signOut.isPending}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-ink hover:bg-canvas"
            >
              <LogOut className="size-4" aria-hidden /> {signOut.isPending ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function DemoBanner() {
  const { workspace } = useSession();
  if (!workspace?.isDemo) return null;
  return (
    <div className="border-b border-accent/15 bg-accent-soft px-4 py-2 text-center text-xs text-accent-hover lg:px-8">
      <BarChart3 className="mr-1.5 inline size-3.5 align-[-2px]" aria-hidden />
      You are viewing <strong>sample data</strong>. All customers, orders and figures in this workspace are fictional.
    </div>
  );
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { workspace } = useSession();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  return (
    <div className="min-h-dvh lg:pl-60">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col bg-ink px-3 py-5 lg:flex">
        <Logo inverted className="mb-8 px-2" />
        <SidebarNav />
        <p className="mt-auto px-2 text-xs text-slate-400">
          {workspace ? `Times shown in ${workspace.timezone.replace(/_/g, ' ')}` : null}
        </p>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            className="absolute inset-0 bg-ink/40"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative flex h-full w-64 flex-col bg-ink px-3 py-5">
            <div className="mb-8 flex items-center justify-between px-2">
              <Logo inverted />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1 text-slate-300 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="flex h-14 items-center gap-3 px-4 lg:px-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="-ml-1 rounded-md p-1.5 text-ink-muted hover:bg-canvas lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <WorkspaceSwitcher className="flex-1" />
          <UserMenu />
        </div>
      </header>
      <DemoBanner />

      <main id="main" className="mx-auto max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}
