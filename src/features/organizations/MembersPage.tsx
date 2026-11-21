import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Mail, Trash2, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useWorkspace } from '@/app/providers/WorkspaceContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { ConfirmButton } from '@/components/ui/confirm'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { RoleBadge } from '@/components/ui/domain'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Avatar, Callout, CopyButton, PageHeader } from '@/components/ui/misc'
import { useToast } from '@/components/ui/toast'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { useSubmit } from '@/features/auth/useSubmit'
import { formatDate, timeAgo } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { Member, Role } from '@/types/api'
import { orgApi, orgKeys } from './api'

const ROLES: Array<{ value: Role; label: string; description: string }> = [
  { value: 'owner', label: 'Owner', description: 'Everything, including deleting the organization and managing owners.' },
  { value: 'admin', label: 'Admin', description: 'Manage projects, services, API keys, members and settings.' },
  { value: 'member', label: 'Member', description: 'View all data, triage errors and manage alert rules.' },
  { value: 'viewer', label: 'Viewer', description: 'Read-only access to dashboards and telemetry.' },
]

const h = columnHelper<Member>()

export default function MembersPage() {
  const { org, can, role } = useWorkspace()
  const { session, refresh } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const members = useQuery({ queryKey: orgKeys.members(org.id), queryFn: () => orgApi.members(org.id) })
  const invites = useQuery({ queryKey: orgKeys.invitations(org.id), queryFn: () => orgApi.invitations(org.id), enabled: can('admin') })
  const [inviting, setInviting] = useState(false)
  const admin = can('admin')

  const changeRole = async (m: Member, r: Role) => {
    try {
      await orgApi.updateMember(org.id, m.user.id, r)
      await qc.invalidateQueries({ queryKey: orgKeys.members(org.id) })
      if (m.user.id === session?.user.id) await refresh()
      toast.success(`${m.user.name} is now ${r}`)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  const columns = useMemo(
    () => [
      h.accessor((m) => m.user.name, {
        id: 'name',
        header: 'Member',
        cell: (c) => (
          <div className="flex items-center gap-2.5">
            <Avatar name={c.row.original.user.name} />
            <div>
              <p className="font-medium">
                {c.row.original.user.name} {c.row.original.user.id === session?.user.id && <span className="text-xs font-normal text-fg-muted">(you)</span>}
              </p>
              <p className="text-xs text-fg-muted">{c.row.original.user.email}</p>
            </div>
          </div>
        ),
      }),
      h.accessor('role', {
        header: 'Role',
        cell: (c) => {
          const m = c.row.original
          const editable = admin && (role === 'owner' || m.role !== 'owner')
          return editable ? (
            <NativeSelect value={m.role} onChange={(e) => changeRole(m, e.target.value as Role)} className="h-7 w-28 text-[13px]" aria-label={`Role of ${m.user.name}`}>
              {ROLES.filter((r) => role === 'owner' || r.value !== 'owner').map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </NativeSelect>
          ) : (
            <RoleBadge role={m.role} />
          )
        },
      }),
      h.accessor('joined_at', { header: 'Joined', cell: (c) => <span className="text-fg-muted">{formatDate(c.getValue())}</span> }),
      h.display({
        id: 'actions',
        header: '',
        cell: (c) => {
          const m = c.row.original
          const self = m.user.id === session?.user.id
          if (!self && !(admin && (role === 'owner' || m.role !== 'owner'))) return null
          return (
            <ConfirmButton
              title={self ? `Leave ${org.name}?` : `Remove ${m.user.name}?`}
              description={self ? 'You lose access to its projects and data.' : `${m.user.email} loses access to ${org.name} immediately.`}
              confirmLabel={self ? 'Leave organization' : 'Remove member'}
              onConfirm={async () => {
                try {
                  await orgApi.removeMember(org.id, m.user.id)
                  if (self) {
                    await refresh()
                    navigate('/')
                  } else await qc.invalidateQueries({ queryKey: orgKeys.members(org.id) })
                } catch (e) {
                  toast.error(errorMessage(e))
                }
              }}
            >
              {(open) => <Button variant="ghost" size="sm" onClick={open}>{self ? 'Leave' : 'Remove'}</Button>}
            </ConfirmButton>
          )
        },
      }),
    ],
    [session, admin, role, org],
  )
  return (
    <>
      <PageHeader title="Team Members" description={`People with access to ${org.name}. Roles apply to every project in the organization.`} actions={admin && <Button variant="primary" onClick={() => setInviting(true)}><UserPlus /> Invite member</Button>} />
      <Card>
        <DataTable columns={columns} data={members.data ?? []} loading={members.isPending} rowId={(m) => m.id} />
      </Card>
      {admin && (
        <Card className="mt-4">
          <CardHeader title="Pending invitations" description="Invitations expire after seven days." />
          {invites.data?.length ? (
            <ul className="divide-y divide-border border-t border-border">
              {invites.data.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                  <Mail className="size-4 text-fg-muted" />
                  <span className="flex-1 font-medium">{i.email}</span>
                  <RoleBadge role={i.role} />
                  {i.status === 'expired' ? <Badge tone="warning">Expired</Badge> : <span className="text-xs text-fg-muted">invited by {i.invited_by} {timeAgo(i.created_at)}</span>}
                  <Button size="icon-sm" variant="ghost" aria-label={`Revoke invitation for ${i.email}`} onClick={async () => { await orgApi.revokeInvite(org.id, i.id); await qc.invalidateQueries({ queryKey: orgKeys.invitations(org.id) }) }}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t border-border px-4 py-3 text-[13px] text-fg-muted">No pending invitations.</p>
          )}
        </Card>
      )}
      <Card className="mt-4">
        <CardHeader title="Roles" />
        <ul className="grid gap-px border-t border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
          {ROLES.map((r) => (
            <li key={r.value} className="bg-surface px-4 py-3">
              <RoleBadge role={r.value} />
              <p className="mt-1.5 text-[13px] text-fg-secondary">{r.description}</p>
            </li>
          ))}
        </ul>
      </Card>
      <InviteDialog open={inviting} onOpenChange={setInviting} />
    </>
  )
}

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { org, role } = useWorkspace()
  const qc = useQueryClient()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [r, setR] = useState<Role>(org.settings.default_member_role)
  const submit = useSubmit(() => orgApi.invite(org.id, { email, role: r }))
  // Set when the server could not email the invitation: share the link by hand.
  const [link, setLink] = useState<{ email: string; url: string } | null>(null)
  const close = (o: boolean) => {
    if (!o) setLink(null)
    onOpenChange(o)
  }
  if (link) {
    return (
      <Dialog open={open} onOpenChange={close}>
        <DialogContent
          title="Share the invitation link"
          description={<>Email delivery is not configured, so no email was sent to <b>{link.email}</b>. Send them this link; it works once and expires in 7 days.</>}
          footer={<Button variant="primary" onClick={() => close(false)}>Done</Button>}
        >
          <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 p-2">
            <code className="min-w-0 flex-1 truncate text-xs" data-testid="invite-link">{link.url}</code>
            <CopyButton value={link.url} label="Copy link" />
          </div>
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        title={`Invite to ${org.name}`}
        description="They'll get an email with a link to join."
        footer={
          <>
            <Button onClick={() => close(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={submit.busy}
              onClick={async () => {
                const res = await submit.run()
                if (res.ok) {
                  qc.invalidateQueries({ queryKey: orgKeys.invitations(org.id) })
                  setEmail('')
                  if (res.value.link) {
                    setLink({ email, url: res.value.link })
                  } else {
                    toast.success(`Invitation sent to ${email}`)
                    onOpenChange(false)
                  }
                }
              }}
            >
              Send invitation
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Email" htmlFor="inv-email" error={submit.fields.email}>
            <Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@example.com" autoFocus />
          </Field>
          <Field label="Role" htmlFor="inv-role" hint={ROLES.find((x) => x.value === r)?.description}>
            <NativeSelect id="inv-role" value={r} onChange={(e) => setR(e.target.value as Role)}>
              {ROLES.filter((x) => role === 'owner' || x.value !== 'owner').map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </NativeSelect>
          </Field>
          {submit.error && !Object.keys(submit.fields).length && <Callout tone="critical">{submit.error}</Callout>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
