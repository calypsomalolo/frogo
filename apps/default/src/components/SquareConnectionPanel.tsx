/**
 * SquareConnectionPanel.tsx
 *
 * Administrator-only Square connection setup. Lives inside Manager View, which
 * is already passcode-gated, so crew screens never see it.
 *
 * This panel never collects, displays, stores or transmits the Square Access
 * Token. It shows WHERE credentials are entered (Space Settings, Secrets) and
 * reports the outcome of read-only tests issued by the protected backend.
 * Commission Reports is deliberately untouched by this step.
 */

import { useEffect, useState } from 'react';
import {
  SQUARE_BASE_URL,
  SQUARE_ENVIRONMENT,
  runSquareCapabilityChecks,
  sanitizeSquareMessage,
  squareRead,
  testSquareLocations,
  verifySquareProductionConnection,
  type SquareVerificationReport,
} from '@/lib/squareConnection';
import { useSquareConnectionStore } from '@/stores/squareConnectionStore';
import { SquareCard, formatHawaiiTime } from './square/SquareCard';
import { SquareCredentialInstructions } from './square/SquareCredentialInstructions';
import { SquareCapabilityList, SquareStatusReport } from './square/SquareStatusReport';

export function SquareConnectionPanel() {
  const connected = useSquareConnectionStore(s => s.connected);
  const lastSuccessAt = useSquareConnectionStore(s => s.lastSuccessAt);
  const businessName = useSquareConnectionStore(s => s.businessName);
  const locations = useSquareConnectionStore(s => s.locations);
  const capabilities = useSquareConnectionStore(s => s.capabilities);
  const lastError = useSquareConnectionStore(s => s.lastError);
  const awaitingCredentials = useSquareConnectionStore(s => s.awaitingCredentials);
  const recordSuccess = useSquareConnectionStore(s => s.recordSuccess);
  const recordCapabilities = useSquareConnectionStore(s => s.recordCapabilities);
  const recordFailure = useSquareConnectionStore(s => s.recordFailure);
  const verifiedLocation = useSquareConnectionStore(s => s.verifiedLocation);
  const recordLocationVerified = useSquareConnectionStore(s => s.recordLocationVerified);

  const [testing, setTesting] = useState(false);
  const [probing, setProbing] = useState(false);
  const [confirmedEntered, setConfirmedEntered] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<SquareVerificationReport | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnostic, setDiagnostic] = useState<{ ok: boolean; detail: string } | null>(null);
  const [chosenLocationId, setChosenLocationId] = useState<string | null>(null);

  async function handleVerify() {
    setVerifying(true);
    try {
      /*
       * The pinned Calypso AM Snorkel ID is always checked, plus the one the
       * administrator picked if they picked one. Square must then confirm the
       * ID from its own records, so nothing unverified can scope a sales read.
       */
      const result = await verifySquareProductionConnection(
        chosenLocationId != null ? [chosenLocationId] : [],
      );
      setVerification(result);
      if (result.authenticated) {
        recordSuccess({ businessName: result.locationName, locations });
        recordLocationVerified(
          result.locationVerified && result.locationId != null
            ? {
                id: result.locationId,
                name: result.locationName ?? 'Calypso AM Snorkel',
                status: result.locationStatus ?? undefined,
              }
            : null,
        );
      } else {
        recordLocationVerified(null);
        recordFailure(result.authError ?? 'Square did not accept the Production credentials.', true);
      }
    } catch (err) {
      setVerification(null);
      recordLocationVerified(null);
      recordFailure('The Production verification could not be completed. Please try again.', false);
    } finally {
      setVerifying(false);
    }
  }

  const canTest = confirmedEntered || connected;
  const showFailure = lastError != null && !connected;

  /*
   * Failures recorded before the credential reference was corrected still sit in
   * the persisted store, so the card would keep saying "Awaiting credentials"
   * about a request that can now succeed. The live check below replaces that
   * verdict with what Square actually answers.
   */
  useEffect(() => {
    if (connected || !awaitingCredentials) return;
    let cancelled = false;
    void (async () => {
      const probe = await squareRead<{ locations?: unknown[] }>('/locations', { maxAttempts: 1 });
      if (cancelled) return;
      if (probe.ok) {
        await testSquareLocations()
          .then(result => {
            if (cancelled) return;
            if (result.ok) {
              recordSuccess({
                businessName: result.businessName,
                locations: result.locations.map(l => ({
                  id: l.id,
                  name: (l.name ?? '').trim().length > 0 ? (l.name as string) : 'Unnamed location',
                  status: l.status,
                  city: l.address?.locality,
                })),
              });
            }
          })
          .catch(() => undefined);
      } else {
        recordFailure(probe.error ?? 'Square did not accept the Production credentials.', true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once per mount: the connection card is the only thing that re-records state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * Connection diagnostic. Runs ONE read-only Locations request and reports the
   * exact outcome, so the connection is judged on what Square actually answered
   * rather than on an assumption. Sanitized before display: no header, token or
   * secret value can reach the screen.
   */
  async function handleDiagnose() {
    setDiagnosing(true);
    try {
      const result = await squareRead<{ locations?: Array<{ id?: string; name?: string }> }>('/locations', {
        maxAttempts: 1,
      });
      const count = Array.isArray(result.data?.locations) ? result.data!.locations!.length : 0;
      setDiagnostic({
        ok: result.ok,
        detail: result.ok
          ? `Square answered HTTP ${result.status}. ${count} location(s) returned for this token.`
          : `Square request failed (${result.status === 0 ? 'no HTTP response' : `HTTP ${result.status}`}). ${sanitizeSquareMessage(
              result.error ?? '',
            )}`,
      });
    } catch (err) {
      setDiagnostic({
        ok: false,
        detail: `The request never reached the proxy. ${sanitizeSquareMessage(err)}`,
      });
    } finally {
      setDiagnosing(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    try {
      const result = await testSquareLocations();
      if (!result.ok) {
        recordFailure(result.error ?? 'Square did not accept the request.', result.credentialProblem === true);
        return;
      }
      recordSuccess({
        businessName: result.businessName,
        locations: result.locations.map(l => ({
          id: l.id,
          name: (l.name ?? '').trim().length > 0 ? (l.name as string) : 'Unnamed location',
          status: l.status,
          city: l.address?.locality,
        })),
      });
    } catch (err) {
      recordFailure('The connection test could not be completed. Please try again.', false);
    } finally {
      setTesting(false);
    }
  }

  async function handleCapabilityChecks() {
    setProbing(true);
    try {
      const checks = await runSquareCapabilityChecks(locations.map(l => l.id));
      recordCapabilities(checks);
    } catch (err) {
      recordFailure('The availability tests could not be completed. Please try again.', false);
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm space-y-5 pb-10">
      <SquareCard title="Square Connection" subtitle="Read-only Production connection">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2 shrink-0">
            <span
              className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                connected ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-amber-500'}`}
            />
          </span>
          <p
            className={`text-[10px] font-bold uppercase tracking-widest ${
              connected ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {connected ? 'Connected' : 'Awaiting credentials'}
          </p>
        </div>
        <dl className="mt-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-white/45">Environment</dt>
            <dd className="font-semibold capitalize text-sky-200">{SQUARE_ENVIRONMENT}</dd>
          </div>
          <div className="flex items-start justify-between gap-3">
            <dt className="shrink-0 text-white/45">API base</dt>
            <dd className="min-w-0 break-all text-right font-mono text-[10px] text-white/60">{SQUARE_BASE_URL}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="shrink-0 text-white/45">Last successful test</dt>
            <dd className="text-right font-semibold text-white/75">{formatHawaiiTime(lastSuccessAt)}</dd>
          </div>
        </dl>
      </SquareCard>

      <SquareCredentialInstructions />

      <SquareCard title="Step 2 - Confirm and test" subtitle="GET /v2/locations, read-only">
        <button
          onClick={() => setConfirmedEntered(v => !v)}
          className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all duration-200 ${
            confirmedEntered ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-white/[0.07] bg-white/[0.02]'
          }`}
          aria-pressed={confirmedEntered}
        >
          <span
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
              confirmedEntered ? 'border-emerald-400 bg-emerald-400' : 'border-white/20'
            }`}
          >
            {confirmedEntered && (
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#0a0a0a"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </span>
          <span className={`text-[11.5px] leading-relaxed ${confirmedEntered ? 'text-emerald-100' : 'text-white/55'}`}>
            I have saved the Square Production access token in Space Settings, Secrets.
          </span>
        </button>

        <button
          onClick={handleTest}
          disabled={!canTest || testing}
          className={`mt-3 flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-bold transition-all duration-200 ${
            !canTest || testing
              ? 'cursor-not-allowed border border-white/[0.07] bg-white/[0.02] text-white/25'
              : 'bg-sky-600 text-white active:bg-sky-700'
          }`}
        >
          {testing ? 'Testing connection' : 'Test Square Connection'}
        </button>

        {!canTest && (
          <p className="mt-2 text-[10.5px] leading-relaxed text-white/35">
            The test stays locked until you confirm the credentials are stored securely.
          </p>
        )}

        {showFailure && (
          <div className="mt-3 rounded-xl border border-red-800/40 bg-red-950/25 px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-red-400">Test failed</p>
            <p className="mt-1 text-[11px] leading-relaxed text-red-200/80">{lastError}</p>
            {awaitingCredentials && (
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-red-200/55">
                This usually means the secret is missing, misnamed, or belongs to a different Square environment. Check
                the key name above, then test again.
              </p>
            )}
          </div>
        )}
      </SquareCard>

      <SquareCard title="Step 2b - Verify Production connection" subtitle="Calypso AM Snorkel, read-only">
        {locations.length > 1 && (
          <div className="mb-3">
            <p className="text-[10px] font-bold uppercase tracking-widest text-white/45">
              Square locations on this account
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-white/40">
              Frogo verifies the Calypso AM Snorkel location on its own. Tap one here only to
              double-check an ID against Square.
            </p>
            <div className="mt-2 space-y-1.5">
              {locations.map(loc => (
                <button
                  key={loc.id}
                  onClick={() => setChosenLocationId(loc.id)}
                  aria-pressed={chosenLocationId === loc.id}
                  className={`flex w-full min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                    chosenLocationId === loc.id
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-white/[0.07] bg-white/[0.02]'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[11.5px] font-semibold text-white/80">{loc.name}</span>
                    <span className="block break-all font-mono text-[9.5px] text-white/35">{loc.id}</span>
                  </span>
                  {chosenLocationId === loc.id && (
                    <span className="shrink-0 text-[9px] font-bold uppercase tracking-widest text-emerald-400">
                      Chosen
                    </span>
                  )}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-white/35">
              A tapped ID is checked against Square's own records before any sales data is read.
            </p>
          </div>
        )}

        <button
          onClick={handleVerify}
          disabled={verifying}
          className={`flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-bold transition-all duration-200 ${
            verifying
              ? 'cursor-not-allowed border border-white/[0.07] bg-white/[0.02] text-white/25'
              : 'bg-emerald-600 text-white active:bg-emerald-700'
          }`}
        >
          {verifying ? 'Verifying with Square' : 'Verify Production connection'}
        </button>
        <p className="mt-2 text-[10.5px] leading-relaxed text-white/35">
          Checks authentication, confirms Calypso AM Snorkel with Square by its own location ID, then reads a 3-day
          sample of completed transactions at that location only. Nothing is created, changed or refunded.
        </p>

        {verifiedLocation != null && (
          <p className="mt-2 rounded-lg border border-emerald-700/40 bg-emerald-950/30 px-3 py-2 text-[10.5px] leading-relaxed text-emerald-200">
            Commission Reports is scoped to {verifiedLocation.name}. No other location is read.
          </p>
        )}

        <button
          onClick={handleDiagnose}
          disabled={diagnosing}
          className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl border border-white/10 px-4 text-xs font-bold text-white/70 active:bg-white/[0.06] disabled:opacity-50"
        >
          {diagnosing ? 'Asking Square' : 'Run connection diagnostic'}
        </button>
        {diagnostic != null && (
          <p
            className={`mt-2 rounded-lg border px-3 py-2 text-[10.5px] leading-relaxed ${
              diagnostic.ok
                ? 'border-emerald-700/40 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-800/40 bg-rose-950/30 text-rose-200'
            }`}
          >
            {diagnostic.detail}
          </p>
        )}

        {verification != null && (
          <div className="mt-3 space-y-2">
            <VerifyRow
              label="Authentication"
              ok={verification.authenticated}
              detail={verification.authenticated ? 'Production token accepted.' : verification.authError ?? 'Failed.'}
            />
            <VerifyRow
              label="Location"
              ok={verification.locationVerified}
              detail={verification.locationDetail}
            />
            {!verification.locationVerified && verification.locationIdsSeen.length > 0 && (
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2">
                <p className="text-[10px] font-bold uppercase tracking-widest text-white/45">
                  Location IDs Square returned
                </p>
                <ul className="mt-1 space-y-0.5">
                  {verification.locationIdsSeen.map((id) => (
                    <li key={id} className="break-all font-mono text-[10px] text-white/60">
                      {id}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[10px] leading-relaxed text-white/35">
                  Confirm the stored Calypso AM Snorkel Location ID equals one of these before any sales data is used.
                </p>
              </div>
            )}
            <VerifyRow
              label="Transactions"
              ok={verification.transactionsRetrieved > 0}
              detail={
                verification.locationVerified
                  ? `${verification.transactionsRetrieved} transaction(s) retrieved from ${verification.reportingWindow.startHawaii} to ${verification.reportingWindow.endHawaii} (Hawaii), ${verification.pagesRead} page(s). ${
                      verification.transactionReadsComplete
                        ? 'All read-only requests completed.'
                        : 'One or more requests failed, so this sample is incomplete.'
                    }`
                  : 'Not queried until the location is verified.'
              }
            />
            {verification.transactions.length > 0 && (
              <ul className="space-y-1.5">
                {verification.transactions.slice(0, 5).map((tx) => (
                  <li
                    key={`${tx.kind}-${tx.squareId}`}
                    className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate font-mono text-[10px] text-white/55">{tx.squareId}</p>
                      <p className="shrink-0 font-mono text-[10.5px] font-bold text-white/85">
                        ${(tx.amountCents / 100).toFixed(2)}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[9.5px] text-white/35">
                      {tx.kind} · {tx.hawaiiDate} (HST) · {tx.occurredAt}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {verification.errors.length > 0 && (
              <div className="rounded-xl border border-amber-800/40 bg-amber-950/25 px-3 py-2">
                {verification.errors.map((err, i) => (
                  <p key={i} className="text-[10.5px] leading-relaxed text-amber-200/75">
                    {err}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </SquareCard>

      {connected && (
        <>
          <SquareStatusReport
            lastSuccessAt={lastSuccessAt}
            businessName={businessName}
            locations={locations}
          />

          <SquareCard title="Step 3 - Read-only availability" subtitle="Nothing is created, changed or refunded">
            <button
              onClick={handleCapabilityChecks}
              disabled={probing}
              className={`flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-bold transition-all duration-200 ${
                probing
                  ? 'cursor-not-allowed border border-white/[0.07] bg-white/[0.02] text-white/25'
                  : 'border border-sky-700/50 bg-sky-950/40 text-sky-200 active:bg-sky-900/50'
              }`}
            >
              {probing ? 'Checking access' : 'Run read-only availability tests'}
            </button>
            <p className="mt-2 text-[10.5px] leading-relaxed text-white/35">
              Checks Payments, Orders, Catalog items, Refunds and team member attribution.
            </p>
            <SquareCapabilityList checks={capabilities} />
          </SquareCard>
        </>
      )}

      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
        <p className="text-[10.5px] leading-relaxed text-white/30">
          <strong className="text-white/50">Security:</strong> every Square request runs server-side through Taskade's
          protected secret proxy. The access token is attached after the request leaves this device, so it never appears
          in app code, the mobile interface, logs, stored records or error messages. Every request in this integration is
          a read. Commission Reports is unchanged and still inactive.
        </p>
      </div>
    </div>
  );
}

function VerifyRow({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-widest text-white/45">{label}</p>
        <span
          className={`text-[9.5px] font-bold uppercase tracking-widest ${ok ? 'text-emerald-400' : 'text-amber-400'}`}
        >
          {ok ? 'Verified' : 'Not verified'}
        </span>
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-white/60">{detail}</p>
    </div>
  );
}
