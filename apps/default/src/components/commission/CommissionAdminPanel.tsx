/**
 * Administrator-only Square controls for Commission Reports.
 *
 * Reuses the existing protected Square client and connection store. No token is
 * read, shown, stored or logged here: the panel only reports the outcome of
 * read-only tests, and every failure string passes through the sanitizer.
 */

import * as React from 'react';
import {
  SQUARE_ENVIRONMENT,
  runSquareCapabilityChecks,
  sanitizeSquareMessage,
  testSquareLocations,
} from '@/lib/squareConnection';
import { useSquareConnectionStore } from '@/stores/squareConnectionStore';
import type { SquareItemMapping } from '@/lib/commissionCloud';
import type { SquareCatalogEntry, SquareSalesDiagnostics } from '@/lib/commissionSquare';
import { SquareSyncDiagnostics } from './SquareSyncDiagnostics';
import { Notice, PrimaryButton, SectionCard, StatTile } from './CommissionUi';

type CommissionClass = SquareItemMapping['commissionClass'];

interface Props {
  mappings: SquareItemMapping[];
  catalog: SquareCatalogEntry[];
  catalogLoading: boolean;
  catalogError: string | null;
  unassignedNotice: Array<{ catalogObjectId: string; name: string; amount: number }>;
  squareDiagnostics: SquareSalesDiagnostics | null;
  onLoadCatalog: () => void;
  onClassify: (entry: SquareCatalogEntry, commissionClass: CommissionClass) => Promise<string | null>;
}

const CLASS_OPTIONS: CommissionClass[] = [
  'Retail Commission',
  'Wetsuit Commission',
  'Excluded From Commission',
  'Unassigned',
];

function formatTimestamp(iso: string | null): string {
  if (iso == null || iso.trim().length === 0) return 'No successful sync yet';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'No successful sync yet';
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function CommissionAdminPanel({
  mappings,
  catalog,
  catalogLoading,
  catalogError,
  unassignedNotice,
  squareDiagnostics,
  onLoadCatalog,
  onClassify,
}: Props) {
  const connected = useSquareConnectionStore((s) => s.connected);
  const lastSuccessAt = useSquareConnectionStore((s) => s.lastSuccessAt);
  const businessName = useSquareConnectionStore((s) => s.businessName);
  const locations = useSquareConnectionStore((s) => s.locations);
  const lastError = useSquareConnectionStore((s) => s.lastError);
  const awaitingCredentials = useSquareConnectionStore((s) => s.awaitingCredentials);
  const recordSuccess = useSquareConnectionStore((s) => s.recordSuccess);
  const recordCapabilities = useSquareConnectionStore((s) => s.recordCapabilities);
  const recordFailure = useSquareConnectionStore((s) => s.recordFailure);

  const [testing, setTesting] = React.useState(false);
  const [classifyError, setClassifyError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');

  const classByObjectId = React.useMemo(() => {
    const map = new Map<string, CommissionClass>();
    for (const mapping of mappings) map.set(mapping.squareObjectId, mapping.commissionClass);
    return map;
  }, [mappings]);

  async function handleTest() {
    setTesting(true);
    try {
      const result = await testSquareLocations();
      if (!result.ok) {
        recordFailure(
          sanitizeSquareMessage(result.error ?? 'Square did not accept the request.'),
          result.credentialProblem === true,
        );
        return;
      }
      recordSuccess({
        businessName: result.businessName,
        locations: result.locations.map((location) => ({
          id: location.id,
          name: (location.name ?? '').trim().length > 0 ? (location.name as string) : 'Unnamed location',
          status: location.status,
          city: location.address?.locality,
        })),
      });
      const checks = await runSquareCapabilityChecks(result.locations.map((location) => location.id));
      recordCapabilities(checks);
    } catch (err) {
      recordFailure(sanitizeSquareMessage(err), false);
    } finally {
      setTesting(false);
    }
  }

  const filteredCatalog = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    const sorted = [...catalog].sort((a, b) => a.name.localeCompare(b.name));
    if (query.length === 0) return sorted.slice(0, 60);
    return sorted.filter((entry) => entry.name.toLowerCase().includes(query)).slice(0, 60);
  }, [catalog, search]);

  const hasCatalog = catalog.length > 0;
  const hasUnassignedSales = unassignedNotice.length > 0;

  return (
    <div className="space-y-3.5">
      <SquareSyncDiagnostics diagnostics={squareDiagnostics} />

      <SectionCard title="Square connection" subtitle="Read-only access through the protected server connection." accent="sky">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <StatTile label="Status" value={connected ? 'Connected' : awaitingCredentials ? 'Awaiting credentials' : 'Not connected'} tone={connected ? 'positive' : 'amber'} />
          <StatTile label="Environment" value={SQUARE_ENVIRONMENT === 'production' ? 'Production' : 'Sandbox'} tone="sky" />
          <StatTile label="Location" value={locations.length > 0 ? locations.map((location) => location.name).join(', ') : 'Not detected yet'} />
          <StatTile label="Last successful sync" value={formatTimestamp(lastSuccessAt)} tone="muted" />
        </div>

        {businessName != null && businessName.trim().length > 0 && (
          <p className="mt-2 text-[11px] text-black/45">Business: {businessName}</p>
        )}

        <div className="mt-3">
          <PrimaryButton variant="outline" onClick={handleTest} busy={testing}>
            Test Square Connection
          </PrimaryButton>
        </div>

        {lastError != null && !connected && (
          <div className="mt-2.5">
            <Notice tone="warn">{lastError}</Notice>
          </div>
        )}

        <p className="mt-2.5 text-[11px] leading-relaxed text-black/40">
          Requests are limited to reading orders, payments, catalog and refunds. Nothing in Square is created, changed,
          refunded or cancelled from Frogo, and the access token never reaches this device.
        </p>
      </SectionCard>

      <SectionCard
        title="Square item mapping"
        subtitle="Assign each Square item so retail and wetsuit sales are never guessed."
        accent="amber"
      >
        {hasUnassignedSales && (
          <div className="mb-2.5">
            <Notice tone="warn">
              {unassignedNotice.length} item(s) appeared in sales with no commission class. They are excluded from both
              pools until classified here.
            </Notice>
          </div>
        )}

        {!hasCatalog ? (
          <div className="space-y-2.5">
            <p className="text-xs text-black/50">
              Load the Square catalog to classify items as retail merchandise, wetsuits, or excluded.
            </p>
            <PrimaryButton variant="outline" onClick={onLoadCatalog} busy={catalogLoading} disabled={!connected}>
              Load Square catalog
            </PrimaryButton>
            {catalogError != null && <Notice tone="warn">{catalogError}</Notice>}
            {!connected && (
              <p className="text-[11px] text-black/45">
                The catalog becomes available once the Square connection test succeeds.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div>
              <label htmlFor="catalog-search" className="mb-1 block text-[11px] font-semibold text-black/60">
                Find an item or category
              </label>
              <input
                id="catalog-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                autoComplete="off"
                className="w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm text-black placeholder:text-black/30"
                placeholder="Search Square catalog"
              />
            </div>

            {classifyError != null && <Notice tone="error">{classifyError}</Notice>}

            <ul className="space-y-1.5">
              {filteredCatalog.map((entry) => {
                const current = classByObjectId.get(entry.id) ?? 'Unassigned';
                return (
                  <li key={entry.id} className="rounded-xl border border-black/20 bg-white px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-black">{entry.name}</p>
                      <p className="text-[10px] uppercase tracking-wide text-black/40">{entry.objectType}</p>
                    </div>
                    <div className="mt-2">
                      <label htmlFor={`class-${entry.id}`} className="sr-only">
                        Commission class for {entry.name}
                      </label>
                      <select
                        id={`class-${entry.id}`}
                        value={current}
                        onChange={async (event) => {
                          setClassifyError(null);
                          const error = await onClassify(entry, event.target.value as CommissionClass);
                          if (error != null) setClassifyError(error);
                        }}
                        className="min-h-11 w-full rounded-lg border border-black/20 bg-white px-2.5 text-xs font-semibold text-black"
                      >
                        {CLASS_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] text-black/40">
                {mappings.filter((mapping) => mapping.commissionClass !== 'Unassigned').length} of {catalog.length}{' '}
                catalog entries classified
              </p>
              <button
                type="button"
                onClick={onLoadCatalog}
                className="min-h-11 rounded-lg px-2 text-[11px] font-bold text-emerald-700 hover:text-emerald-800"
              >
                Reload catalog
              </button>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
