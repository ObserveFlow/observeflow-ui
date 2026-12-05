import { Badge } from '@/components/ui/badge'
import { CodeBlock, Callout } from '@/components/ui/misc'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Language } from '@/types/api'

export const INGEST_URL = import.meta.env.VITE_INGEST_URL || 'https://observeflow.internal:8443'

interface Props {
  language: Language
  service: string
  environment: string
  apiKey?: string
  publicKey?: boolean
}

/** Setup steps for a service. Go has a released SDK; HTTP/JSON works from any language today. */
export function SdkInstructions({ language, service, environment, apiKey, publicKey }: Props) {
  const key = apiKey ?? '<your API key>'
  const go = language === 'go'
  return (
    <Tabs defaultValue={go ? 'sdk' : language === 'other' ? 'http' : 'sdk'}>
      <TabsList>
        {language !== 'other' && <TabsTrigger value="sdk">{SDK_LABEL[language]}</TabsTrigger>}
        <TabsTrigger value="http">HTTP / JSON</TabsTrigger>
        <TabsTrigger value="otel">Traces &amp; metrics</TabsTrigger>
      </TabsList>
      {language !== 'other' && (
        <TabsContent value="sdk" className="pt-4">
          {go ? <GoSteps service={service} environment={environment} apiKey={key} /> : <PlannedSdk language={language} service={service} environment={environment} apiKey={key} publicKey={publicKey} />}
        </TabsContent>
      )}
      <TabsContent value="http" className="pt-4">
        <HttpSteps service={service} environment={environment} apiKey={key} />
      </TabsContent>
      <TabsContent value="otel" className="pt-4">
        <OtelSteps service={service} environment={environment} apiKey={key} />
      </TabsContent>
    </Tabs>
  )
}

const SDK_LABEL: Record<Language, string> = {
  go: 'Go SDK',
  react: 'React SDK',
  javascript: 'JavaScript SDK',
  node: 'Node.js SDK',
  python: 'Python SDK',
  php: 'PHP SDK',
  java: 'Java SDK',
  other: 'SDK',
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-fg-secondary">{n}</span>
      <div className="min-w-0 flex-1">
        <p className="mb-2 text-[13px] font-medium">{title}</p>
        {children}
      </div>
    </div>
  )
}

function GoSteps({ service, environment, apiKey }: { service: string; environment: string; apiKey: string }) {
  return (
    <div className="flex flex-col gap-5">
      <Step n={1} title="Add the SDK">
        <CodeBlock language="shell" code="go get github.com/ObserveFlow/observeflow-go@latest" />
      </Step>
      <Step n={2} title="Call Configure first in main">
        <CodeBlock
          language="go"
          code={`import observeflow "github.com/ObserveFlow/observeflow-go"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	observeflow.Configure(observeflow.Configuration{
		Service:     "${service}",
		AppVersion:  version,
		MainContext: ctx, // on SIGTERM, send the events still queued
	})
	// ...
}`}
        />
      </Step>
      <Step n={3} title="Set the key and endpoint in the deployment's environment">
        <CodeBlock
          language="shell"
          code={`OBSERVEFLOW_API_KEY=${apiKey}
OBSERVEFLOW_ENDPOINT=${INGEST_URL}
OBSERVEFLOW_ENVIRONMENT=${environment}`}
        />
      </Step>
      <Step n={4} title="Report errors and logs">
        <CodeBlock
          language="go"
          code={`if err := chargeCard(ctx, booking); err != nil {
	observeflow.Error(err, observeflow.Fields{"booking_id": booking.ID})
	return err
}
observeflow.Info("booking created", observeflow.Fields{"booking_id": booking.ID})

// Report panics in HTTP handlers:
http.ListenAndServe(addr, observeflow.Handler(mux))`}
        />
      </Step>
      <Step n={5} title="Send traces and metrics (optional)">
        <CodeBlock
          language="go"
          code={`import "github.com/ObserveFlow/observeflow-go/observeflowotel"

// Same configuration as observeflow.Configure; uses OpenTelemetry under the hood.
shutdown, err := observeflowotel.Start(ctx, cfg)
if err != nil {
	log.Fatal(err)
}
defer shutdown(context.Background())

// Instrument with any OpenTelemetry library, e.g. otelhttp.NewHandler(mux, "server").
// Pass ctx when reporting, and the error shows on its trace:
observeflow.Error(err, ctx)`}
        />
      </Step>
    </div>
  )
}

/** Any OpenTelemetry SDK can send traces and metrics, configured by the standard variables. */
function OtelSteps({ service, environment, apiKey }: { service: string; environment: string; apiKey: string }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-fg-secondary">
        ObserveFlow receives traces and metrics in OpenTelemetry's protocol (OTLP over gRPC, or HTTP at <code className="font-mono text-xs">/v1/traces</code> and{' '}
        <code className="font-mono text-xs">/v1/metrics</code>). Point any OpenTelemetry SDK or Collector at it with these standard variables:
      </p>
      <CodeBlock
        language="shell"
        code={`OTEL_EXPORTER_OTLP_ENDPOINT=${INGEST_URL}
OTEL_EXPORTER_OTLP_PROTOCOL=grpc        # or http/protobuf
OTEL_EXPORTER_OTLP_HEADERS=authorization=Bearer%20${apiKey}
OTEL_SERVICE_NAME=${service}
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=${environment}`}
      />
      <p className="text-xs text-fg-muted">
        The API key decides the service and environment the data is filed under. Errors reported with the trace context (trace_id and span_id) link to their trace.
      </p>
    </div>
  )
}

function PlannedSdk({ language, service, environment, apiKey, publicKey }: { language: Language; service: string; environment: string; apiKey: string; publicKey?: boolean }) {
  const pkg = language === 'javascript' ? 'observeflow-js' : `observeflow-${language}`
  const snippet: Record<string, { install: string; code: string; lang: string }> = {
    react: {
      install: `npm install @observeflow/react`,
      lang: 'tsx',
      code: `import { ObserveFlowProvider } from '@observeflow/react'

<ObserveFlowProvider
  apiKey="${apiKey}"   // public key: safe in the browser, limited to allowed origins
  endpoint="${INGEST_URL}"
  service="${service}"
  environment="${environment}"
>
  <App />
</ObserveFlowProvider>`,
    },
    javascript: {
      install: `npm install @observeflow/browser`,
      lang: 'js',
      code: `import { init } from '@observeflow/browser'

init({ apiKey: '${apiKey}', endpoint: '${INGEST_URL}', service: '${service}', environment: '${environment}' })`,
    },
    node: {
      install: `npm install @observeflow/node`,
      lang: 'ts',
      code: `import * as observeflow from '@observeflow/node'

observeflow.init({ service: '${service}' }) // reads OBSERVEFLOW_API_KEY, _ENDPOINT, _ENVIRONMENT
observeflow.error(err, { jobId })`,
    },
    python: {
      install: `pip install observeflow`,
      lang: 'python',
      code: `import observeflow

observeflow.init(service="${service}")  # reads OBSERVEFLOW_API_KEY, _ENDPOINT, _ENVIRONMENT
observeflow.error(exc, fields={"quote_id": quote_id})`,
    },
    php: {
      install: `composer require observeflow/observeflow-php`,
      lang: 'php',
      code: `ObserveFlow\\init(['service' => '${service}']); // reads OBSERVEFLOW_* variables
ObserveFlow\\error($e, ['lead_id' => $lead->id]);`,
    },
    java: {
      install: `implementation("io.observeflow:observeflow-java:0.1.0")`,
      lang: 'kotlin',
      code: `ObserveFlow.init(Config.builder().service("${service}").build());
ObserveFlow.error(e, Map.of("orderId", orderId));`,
    },
  }
  const s = snippet[language]
  return (
    <div className="flex flex-col gap-4">
      <Callout tone="warning" title={<span className="flex items-center gap-2">{pkg} is planned <Badge tone="outline">not released</Badge></span>}>
        Only the Go SDK exists today. Until the {SDK_LABEL[language]} ships, send events with the HTTP / JSON tab, which works from any language. The snippet below shows the intended API.
      </Callout>
      {publicKey && <Callout tone="info">Browser keys are public: they can only send telemetry, only from the allowed origins, and are rate limited.</Callout>}
      <CodeBlock language="shell" code={s.install} />
      <CodeBlock language={s.lang} code={s.code} />
      {language !== 'react' && language !== 'javascript' && (
        <CodeBlock
          language="shell"
          code={`OBSERVEFLOW_API_KEY=${apiKey}
OBSERVEFLOW_ENDPOINT=${INGEST_URL}
OBSERVEFLOW_ENVIRONMENT=${environment}`}
        />
      )}
    </div>
  )
}

function HttpSteps({ service, environment, apiKey }: { service: string; environment: string; apiKey: string }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-fg-secondary">
        Any language can POST JSON to the ingestion endpoint. Generate a UUID for each event; resending the same <code className="font-mono text-xs">eventId</code> never stores a duplicate.
      </p>
      <CodeBlock
        language="shell"
        code={`curl -sS ${INGEST_URL}/observeflow.v1.ObserveFlowService/Notify \\
  -H 'Content-Type: application/json' \\
  -H "Authorization: Bearer ${apiKey}" \\
  -d '{
    "source": { "service": "${service}", "environment": "${environment}", "sdkName": "curl" },
    "events": [{
      "eventId": "'$(uuidgen)'",
      "timestamp": "'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",
      "severity": "SEVERITY_ERROR",
      "message": "test event from ${service}",
      "errorType": "TestError"
    }]
  }'`}
      />
      <p className="text-xs text-fg-muted">A successful call returns {'{"acceptedCount":1}'}. Rejected events are listed with a reason in the response.</p>
    </div>
  )
}
