'use client';

import { useState } from 'react';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import type { PortalState, TeamIntegrations } from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { PageHeader } from '../../../components/page-header';
import { ErrorNote, Field, Input, Select, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { revalidate, useAction, useApi } from '../../../lib/hooks';

export default function TeamIntegrationsPage() {
  return (
    <AppShell>
      <Integrations />
    </AppShell>
  );
}

/**
 * Spec 049: the board's links. GitHub sends pushes, CI runs and Vercel's deploys through a webhook
 * signed with a secret made here (shown once). Render is asked for its deploys with an API key
 * pasted here. Neither key ever comes back from the API.
 */
function Integrations() {
  const portal = useApi<PortalState>('/portal');
  const developer = portal.data?.cohort === 'developer';
  const state = useApi<TeamIntegrations>(developer ? '/team/integrations' : null);
  if (!portal.data) return <Spinner />;
  if (!developer) return <ErrorNote message="Integrations are for the developer." />;
  if (!state.data) return <Spinner />;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Team integrations" />
      <GithubCard state={state.data.github} />
      <RenderCard state={state.data.render} />
    </div>
  );
}

function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <p className={ok ? 'flex items-center gap-1.5 text-sm text-success' : 'flex items-center gap-1.5 text-sm text-ink-muted'}>
      {ok ? <CheckCircle2 size={16} aria-hidden /> : <CircleAlert size={16} aria-hidden />}
      {children}
    </p>
  );
}

function GithubCard({ state }: { state: TeamIntegrations['github'] }) {
  const action = useAction();
  const [secret, setSecret] = useState<string | null>(null);
  // The API's own address (Render): GitHub calls it directly, not through lifeportal.one.
  const url = state.webhookUrl;
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">GitHub (commits, CI and Vercel)</h2>
      <Status ok={state.connected}>
        {state.connected ? (state.lastEventAt ? `Connected · last delivery ${new Date(state.lastEventAt).toLocaleString()}` : 'Connected · no delivery yet') : 'Not connected'}
      </Status>
      {secret ? (
        <div className="space-y-2 text-sm">
          <p>In the repository on GitHub: Settings → Webhooks → Add webhook, with:</p>
          <Field label="Payload URL">
            <Input readOnly value={url} onFocus={(event) => event.target.select()} />
          </Field>
          <p>Content type: <strong>application/json</strong></p>
          <Field label="Secret (shown only now)">
            <Input readOnly value={secret} onFocus={(event) => event.target.select()} />
          </Field>
          <p>Events: choose “Let me select individual events” and tick <strong>Pushes</strong>, <strong>Workflow runs</strong> and <strong>Deployment statuses</strong>.</p>
        </div>
      ) : (
        <p className="text-sm text-ink-muted">A commit that names a task (like LP-12) in its message is linked to it, with its CI run and its Vercel deploy.</p>
      )}
      {action.error && <ErrorNote message={action.error} />}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={action.pending}
          onClick={() =>
            void action.run(async () => {
              const made = await api.post<{ secret: string }>('/team/integrations/github');
              setSecret(made.secret);
              await revalidate('/team/integrations');
            })
          }
        >
          {state.connected ? 'Make a new secret' : 'Connect GitHub'}
        </button>
        {state.connected && (
          <button
            type="button"
            className="btn-ghost"
            disabled={action.pending}
            onClick={() =>
              void action.run(async () => {
                await api.delete('/team/integrations/github');
                setSecret(null);
                await revalidate('/team/integrations');
              })
            }
          >
            Disconnect
          </button>
        )}
      </div>
    </section>
  );
}

function RenderCard({ state }: { state: TeamIntegrations['render'] }) {
  const action = useAction();
  const [key, setKey] = useState('');
  const [services, setServices] = useState<{ id: string; name: string }[] | null>(null);
  const list = useApi<{ services: { id: string; name: string }[] }>(state.connected && !services ? '/team/integrations/render/services' : null);
  const choices = services ?? list.data?.services ?? [];
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Render (the API’s deploys)</h2>
      <Status ok={state.connected && !!state.serviceId && !state.error}>
        {!state.connected
          ? 'Not connected'
          : !state.serviceId
            ? 'Key saved · choose the service'
            : state.error
              ? `${state.serviceName}: ${state.error}`
              : `${state.serviceName}${state.lastCheckedAt ? ` · checked ${new Date(state.lastCheckedAt).toLocaleTimeString()}` : ''}`}
      </Status>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () => {
            const answer = await api.put<{ services: { id: string; name: string }[] }>('/team/integrations/render/key', { key });
            setServices(answer.services);
            setKey('');
            await revalidate('/team/integrations');
          });
        }}
      >
        <Field label={state.connected ? 'Replace the API key' : 'Render API key'} hint="Render → Account settings → API keys. It is stored encrypted and never shown again.">
          <Input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} placeholder="rnd_…" />
        </Field>
        <button type="submit" className="btn-primary" disabled={action.pending || key.trim().length < 10}>
          Save key
        </button>
      </form>
      {state.connected && choices.length > 0 && (
        <Field label="The API’s service">
          <Select
            value={state.serviceId ?? ''}
            onChange={(event) =>
              void action.run(async () => {
                await api.put('/team/integrations/render/service', { serviceId: event.target.value });
                await revalidate('/team/integrations');
              })
            }
          >
            <option value="" disabled>
              Choose…
            </option>
            {choices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {action.error && <ErrorNote message={action.error} />}
      {state.connected && (
        <button
          type="button"
          className="btn-ghost"
          disabled={action.pending}
          onClick={() =>
            void action.run(async () => {
              await api.delete('/team/integrations/render');
              setServices(null);
              await revalidate('/team/integrations');
            })
          }
        >
          Disconnect Render
        </button>
      )}
    </section>
  );
}
