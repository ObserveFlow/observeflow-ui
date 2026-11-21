import { Bell, Bug, ChartColumn, Boxes, KeyRound, LayoutDashboard, LogOut, Monitor, Moon, ScrollText, Settings, Sun, UserRound, Users, Waypoints, FolderKanban } from 'lucide-react'
import { NavLink, useNavigate } from 'react-router'
import type { ReactNode } from 'react'
import { useTheme } from '@/app/providers/ThemeProvider'
import { useWorkspace } from '@/app/providers/WorkspaceContext'
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from '@/components/ui/dropdown'
import { Avatar } from '@/components/ui/misc'
import { useAuth } from '@/features/auth/AuthProvider'
import { API_MODE } from '@/services/api/client'
import { cn } from '@/lib/utils'
import { Logo } from './Logo'
import { OrgSwitcher, ProjectSwitcher } from './Switchers'

function Item({ to, icon, children, disabled, onNavigate }: { to: string; icon: ReactNode; children: ReactNode; disabled?: boolean; onNavigate?: () => void }) {
  if (disabled)
    return (
      <span className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] text-fg-muted opacity-50 [&_svg]:size-4" title="Create a project first">
        {icon}
        {children}
      </span>
    )
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] font-medium text-fg-secondary transition-colors hover:bg-surface-2 hover:text-fg [&_svg]:size-4',
          isActive && 'bg-surface-2 text-fg [&_svg]:text-primary',
        )
      }
    >
      {icon}
      {children}
    </NavLink>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="px-2 pt-3 pb-1 text-[11px] font-medium tracking-wide text-fg-muted uppercase">{label}</p>
      {children}
    </div>
  )
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { project, p, o } = useWorkspace()
  const none = !project
  return (
    <nav className="flex h-full flex-col bg-sidebar" aria-label="Main">
      <div className="flex h-12 items-center justify-between px-4">
        <Logo className="text-[15px]" />
        {API_MODE === 'mock' && <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning-text" title="Running against the in-browser demo backend">DEMO</span>}
      </div>
      <div className="flex flex-col gap-0.5 px-2">
        <OrgSwitcher />
        <ProjectSwitcher />
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        <Group label="Observability">
          <Item to={p('overview')} icon={<LayoutDashboard />} disabled={none} onNavigate={onNavigate}>Overview</Item>
          <Item to={p('errors')} icon={<Bug />} disabled={none} onNavigate={onNavigate}>Errors</Item>
          <Item to={p('logs')} icon={<ScrollText />} disabled={none} onNavigate={onNavigate}>Logs</Item>
          <Item to={p('traces')} icon={<Waypoints />} disabled={none} onNavigate={onNavigate}>Traces</Item>
          <Item to={p('metrics')} icon={<ChartColumn />} disabled={none} onNavigate={onNavigate}>Metrics</Item>
          <Item to={p('alerts')} icon={<Bell />} disabled={none} onNavigate={onNavigate}>Alerts</Item>
        </Group>
        <Group label="Management">
          <Item to={p('services')} icon={<Boxes />} disabled={none} onNavigate={onNavigate}>Services</Item>
          <Item to={p('api-keys')} icon={<KeyRound />} disabled={none} onNavigate={onNavigate}>API Keys</Item>
          <Item to={o('projects')} icon={<FolderKanban />} onNavigate={onNavigate}>Projects</Item>
          <Item to={o('members')} icon={<Users />} onNavigate={onNavigate}>Team Members</Item>
          <Item to={o('settings')} icon={<Settings />} onNavigate={onNavigate}>Settings</Item>
        </Group>
      </div>
      <UserMenu />
    </nav>
  )
}

function UserMenu() {
  const { session, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const { o } = useWorkspace()
  const navigate = useNavigate()
  if (!session) return null
  return (
    <div className="border-t border-border p-2">
      <Dropdown>
        <DropdownTrigger className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-2">
          <Avatar name={session.user.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{session.user.name}</span>
            <span className="block truncate text-[11px] text-fg-muted">{session.user.email}</span>
          </span>
        </DropdownTrigger>
        <DropdownContent align="start" className="w-56">
          <DropdownItem onSelect={() => navigate(o('profile'))}>
            <UserRound /> Profile
          </DropdownItem>
          <DropdownSeparator />
          <DropdownLabel>Theme</DropdownLabel>
          {(
            [
              ['light', 'Light', <Sun key="l" />],
              ['dark', 'Dark', <Moon key="d" />],
              ['system', 'System', <Monitor key="s" />],
            ] as const
          ).map(([v, label, icon]) => (
            <DropdownItem key={v} onSelect={() => setTheme(v)}>
              {icon}
              <span className="flex-1">{label}</span>
              {theme === v && <span className="text-xs text-primary">●</span>}
            </DropdownItem>
          ))}
          <DropdownSeparator />
          <DropdownItem
            onSelect={async () => {
              await logout()
              navigate('/login')
            }}
          >
            <LogOut /> Sign out
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
    </div>
  )
}
