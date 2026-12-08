'use client';

import { useState } from 'react';
import type { CatalogueAdminRow, PortalState } from '@life-portal/shared-types';
import { AppShell, PageHeader } from '../../../components/app-shell';
import { EmptyState, ErrorNote, Input, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';

export default function ExerciseNamesPage() {
  return (
    <AppShell>
      <ExerciseNames />
    </AppShell>
  );
}

/**
 * LP-270: the developer renames shared catalogue exercises, so they read like the apps people come
 * from. The old name stays a search name; a renamed row keeps its name when the catalogue updates.
 */
function ExerciseNames() {
  const portal = useApi<PortalState>('/portal');
  const allowed = portal.data?.cohort === 'developer';
  const [query, setQuery] = useState('');
  const list = useApi<CatalogueAdminRow[]>(allowed ? `/training/catalogue-admin/exercises?q=${encodeURIComponent(query.trim())}` : null);
  const [editing, setEditing] = useState<string | null>(null);
  if (!portal.data) return <Spinner />;
  if (!allowed) return <ErrorNote message="Exercise names are for the developer." />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Exercise names" />
      <Input type="search" placeholder="Find an exercise" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find an exercise" className="field mb-4 w-full" />
      {!list.data ? (
        <Spinner />
      ) : !list.data.length ? (
        <EmptyState message="No catalogue exercise has that name." />
      ) : (
        <ul className="space-y-2">
          {list.data.map((row) =>
            editing === row.id ? (
              <RenameForm key={row.id} row={row} onDone={async () => { setEditing(null); await list.mutate(); }} onCancel={() => setEditing(null)} />
            ) : (
              <li key={row.id} className="card flex items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{row.name}</p>
                  <p className="text-xs text-ink-muted">
                    {row.equipmentType.replace('_', ' ')}
                    {row.source === 'life-portal' ? ' · added by Life Portal' : ''}
                    {row.renamedAt ? ' · renamed by hand' : ''}
                  </p>
                  {row.aliases.length > 0 && <p className="mt-1 text-xs text-ink-muted">Also found as: {row.aliases.join(', ')}</p>}
                </div>
                <button type="button" className="btn-ghost shrink-0" onClick={() => setEditing(row.id)}>
                  Rename
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function RenameForm({ row, onDone, onCancel }: { row: CatalogueAdminRow; onDone: () => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(row.name);
  const [aliases, setAliases] = useState(row.aliases.join(', '));
  const action = useAction();
  const save = () =>
    void action.run(async () => {
      await api.patch(`/training/catalogue-admin/exercises/${row.id}`, {
        name,
        aliases: aliases.split(',').map((alias) => alias.trim()).filter(Boolean),
      });
      await onDone();
    });
  return (
    <li className="card space-y-3 p-3">
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Name</span>
        <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} className="field w-full" />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Also found as (comma separated)</span>
        <Input value={aliases} onChange={(event) => setAliases(event.target.value)} className="field w-full" />
      </label>
      <p className="text-xs text-ink-muted">The old name is kept as a search name. Past workouts keep the name they were logged with.</p>
      {action.error && <ErrorNote message={action.error} />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn-primary" disabled={action.pending || name.trim().length < 2} onClick={save}>
          {action.pending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </li>
  );
}
