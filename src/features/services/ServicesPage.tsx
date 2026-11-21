import { Boxes, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useProject } from '@/app/providers/WorkspaceContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { LanguageTag } from '@/components/ui/domain'
import { EmptyState, Mono, PageHeader } from '@/components/ui/misc'
import { DataTable, columnHelper } from '@/components/tables/DataTable'
import { timeAgo } from '@/lib/format'
import type { Service } from '@/types/api'
import { useServices } from './api'
import { CreateServiceDialog } from './CreateServiceDialog'
import { IntegrationStatus } from './IntegrationStatus'

const h = columnHelper<Service>()

export default function ServicesPage() {
  const { project, can, p } = useProject()
  const services = useServices(project.organization_id, project.id)
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(params.get('new') === '1' && can('admin'))
  const navigate = useNavigate()
  const columns = useMemo(
    () => [
      h.accessor('name', {
        header: 'Service',
        cell: (c) => (
          <div>
            <p className="font-medium">{c.getValue()}</p>
            {c.row.original.description && <p className="text-xs text-fg-muted">{c.row.original.description}</p>}
          </div>
        ),
      }),
      h.accessor((s) => s.integration.language, { id: 'language', header: 'Language', cell: (c) => <LanguageTag language={c.row.original.integration.language} /> }),
      h.accessor((s) => s.integration.framework, { id: 'framework', header: 'Framework', cell: (c) => c.getValue() || <span className="text-fg-muted">—</span> }),
      h.accessor((s) => s.integration.sdk_name, { id: 'sdk', header: 'SDK', cell: (c) => <Mono className="text-fg-secondary">{c.getValue()} {c.row.original.integration.sdk_version}</Mono> }),
      h.accessor('environments', { header: 'Environments', enableSorting: false, cell: (c) => <div className="flex flex-wrap gap-1">{c.getValue().map((e) => <Badge key={e.id} tone="outline">{e.name}</Badge>)}</div> }),
      h.accessor('last_seen_at', { header: 'Integration', cell: (c) => <IntegrationStatus lastSeen={c.getValue()} /> }),
      h.accessor('created_at', { header: 'Created', cell: (c) => <span className="text-fg-muted">{timeAgo(c.getValue())}</span> }),
    ],
    [],
  )
  return (
    <>
      <PageHeader
        title="Services"
        description={`Independently deployed components of ${project.name}. Each can use a different language and reports with its own keys.`}
        actions={
          can('admin') && (
            <Button variant="primary" onClick={() => setOpen(true)}>
              <Plus /> Add service
            </Button>
          )
        }
      />
      <Card>
        <DataTable
          columns={columns}
          data={services.data ?? []}
          loading={services.isPending}
          rowId={(r) => r.id}
          onRowClick={(r) => navigate(p(`services/${r.id}`))}
          empty={
            <EmptyState icon={<Boxes />} title="No services yet" action={can('admin') && <Button variant="primary" onClick={() => setOpen(true)}><Plus /> Add your first service</Button>}>
              Add a service for each part of {project.name} you want to monitor, such as an API, a web app or a worker.
            </EmptyState>
          }
        />
      </Card>
      <CreateServiceDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (!o && params.get('new')) setParams({}, { replace: true })
        }}
      />
    </>
  )
}
