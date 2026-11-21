import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, MoreHorizontal, RefreshCw, Ban } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmButton } from '@/components/ui/confirm'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from '@/components/ui/dropdown'
import { NativeSelect } from '@/components/ui/input'
import { EmptyState, Mono } from '@/components/ui/misc'
import { useToast } from '@/components/ui/toast'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { formatDateTime, timeAgo } from '@/lib/format'
import { errorMessage } from '@/services/api/errors'
import type { ApiKey, CreatedApiKey, Service } from '@/types/api'
import { serviceApi, serviceKeys } from './api'
import { SecretReveal } from './SecretReveal'

const h = columnHelper<ApiKey>()

export function ApiKeyTable({ keys, loading, services, canManage, showService, projectId }: { keys: ApiKey[]; loading: boolean; services: Service[]; canManage: boolean; showService?: boolean; projectId: string }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [rotated, setRotated] = useState<CreatedApiKey | null>(null)
  const [showRevoked, setShowRevoked] = useState(false)
  const [legacy, setLegacy] = useState<ApiKey | null>(null)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: serviceKeys.projectKeys(projectId) })
    for (const s of services) qc.invalidateQueries({ queryKey: serviceKeys.keys(s.id) })
  }
  const visible = showRevoked ? keys : keys.filter((k) => !k.revoked_at)
  const revokedCount = keys.length - keys.filter((k) => !k.revoked_at).length
  const columns = useMemo(
    () => [
      h.accessor('name', {
        header: 'Key',
        cell: (c) => (
          <div>
            <p className="font-medium">{c.getValue()}</p>
            <Mono className="text-fg-muted">{c.row.original.prefix}••••••••</Mono>
          </div>
        ),
      }),
      ...(showService ? [h.accessor((k) => services.find((s) => s.id === k.service_id)?.name ?? '—', { id: 'service', header: 'Service' })] : []),
      h.accessor('environment', { header: 'Environment', cell: (c) => <Badge tone="outline">{c.getValue()}</Badge> }),
      h.accessor('kind', {
        header: 'Type',
        cell: (c) => (
          <span title={c.row.original.allowed_origins.join(', ')}>
            {c.getValue() === 'public' ? <Badge tone="info">Public</Badge> : <Badge tone="neutral">Secret</Badge>}
            {c.getValue() === 'public' && <span className="ml-1 text-xs text-fg-muted">{c.row.original.allowed_origins.length} origin{c.row.original.allowed_origins.length === 1 ? '' : 's'}</span>}
          </span>
        ),
      }),
      h.accessor('created_at', { header: 'Created', cell: (c) => <span title={formatDateTime(c.getValue())} className="text-fg-secondary">{timeAgo(c.getValue())} by {c.row.original.created_by}</span> }),
      h.accessor('last_used_at', { header: 'Last used', cell: (c) => <span className="text-fg-muted">{timeAgo(c.getValue())}</span> }),
      h.accessor('revoked_at', { header: 'Status', cell: (c) => (c.getValue() ? <Badge tone="neutral" title={formatDateTime(c.getValue()!)}>Revoked</Badge> : <Badge tone="good">Active</Badge>) }),
      h.display({
        id: 'actions',
        header: '',
        cell: (c) => {
          const k = c.row.original
          if (!canManage || k.revoked_at) return null
          return (
            <ConfirmButton
              title="Revoke API key"
              description={<>Revoke <b>{k.name}</b>? Services using it stop being able to send telemetry immediately. This cannot be undone.</>}
              confirmLabel="Revoke key"
              onConfirm={async () => {
                try {
                  await serviceApi.revokeKey(k.organization_id, k.project_id, k.id)
                  toast.success(`${k.name} revoked`)
                  refresh()
                } catch (e) {
                  toast.error(errorMessage(e))
                }
              }}
            >
              {(openRevoke) => (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${k.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    <DropdownItem
                      onSelect={async () => {
                        if (k.legacy) {
                          setLegacy(k)
                          return
                        }
                        try {
                          setRotated(await serviceApi.rotateKey(k.organization_id, k.project_id, k.id))
                          refresh()
                        } catch (e) {
                          toast.error(errorMessage(e))
                        }
                      }}
                    >
                      <RefreshCw /> Rotate (new key, revoke this one)
                    </DropdownItem>
                    <DropdownItem danger onSelect={openRevoke}>
                      <Ban /> Revoke
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              )}
            </ConfirmButton>
          )
        },
      }),
    ],
    [services, canManage, showService],
  )
  return (
    <>
      <DataTable columns={columns} data={visible} loading={loading} rowId={(k) => k.id} rowClassName={(k) => (k.revoked_at ? 'opacity-60' : undefined)} empty={<EmptyState icon={<KeyRound />} title="No active keys">Create a key so this service can send telemetry.</EmptyState>} />
      {revokedCount > 0 && (
        <div className="border-t border-border px-4 py-2">
          <button className="cursor-pointer text-xs text-fg-muted hover:text-fg" onClick={() => setShowRevoked((x) => !x)}>
            {showRevoked ? 'Hide' : 'Show'} {revokedCount} revoked key{revokedCount === 1 ? '' : 's'}
          </button>
        </div>
      )}
      <LegacyRotateDialog
        apiKey={legacy}
        services={services}
        onClose={() => setLegacy(null)}
        onRotated={(r) => {
          setLegacy(null)
          setRotated(r)
          refresh()
        }}
      />
      <Dialog open={!!rotated} onOpenChange={(o) => !o && setRotated(null)}>
        <DialogContent title="Key rotated" description="The old key is revoked. Deploy the new key to the service." footer={<Button variant="primary" onClick={() => setRotated(null)}>I've copied the key</Button>}>
          {rotated && <SecretReveal secret={rotated.secret} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Legacy keys belong to no service yet; rotating one moves it to a chosen service and environment. */
function LegacyRotateDialog({ apiKey, services, onClose, onRotated }: { apiKey: ApiKey | null; services: Service[]; onClose: () => void; onRotated: (r: CreatedApiKey) => void }) {
  const toast = useToast()
  const [serviceId, setServiceId] = useState('')
  const [envId, setEnvId] = useState('')
  const [busy, setBusy] = useState(false)
  const svc = services.find((s) => s.id === serviceId)
  const envs = svc?.environments ?? []
  const submit = async () => {
    if (!apiKey || !serviceId || !envId) return
    setBusy(true)
    try {
      onRotated(await serviceApi.rotateKey(apiKey.organization_id, apiKey.project_id, apiKey.id, { service_id: serviceId, environment_id: envId }))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={!!apiKey}
      onOpenChange={(o) => {
        if (!o) {
          setServiceId('')
          setEnvId('')
          onClose()
        }
      }}
    >
      <DialogContent
        title="Rotate legacy key"
        description={<>Legacy keys came from a v1 config file. Pick the service and environment the new key belongs to; <b>{apiKey?.name}</b> is revoked.</>}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!serviceId || !envId || busy} onClick={submit}>Rotate key</Button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block text-fg-muted">Service</span>
            <NativeSelect aria-label="Service" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setEnvId('') }}>
              <option value="">Choose a service</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </NativeSelect>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-fg-muted">Environment</span>
            <NativeSelect aria-label="Environment" value={envId} disabled={!svc} onChange={(e) => setEnvId(e.target.value)}>
              <option value="">Choose an environment</option>
              {envs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </NativeSelect>
          </label>
        </div>
      </DialogContent>
    </Dialog>
  )
}
