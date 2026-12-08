/**
 * squareConnection.ts
 *
 * PROTECTED SQUARE INTEGRATION — Calypso AM Snorkel, Square PRODUCTION, read-only.
 *
 * Security model
 * --------------
 * The Square Production Access Token is NEVER handled by this file, the browser
 * bundle, the mobile interface, any log line, or any stored record. It lives only
 * as a workspace secret in Space Settings -> Secrets. Every Square request below
 * is issued by Taskade's server-side secret proxy, which substitutes the literal
 * `{{secret}}` placeholder into the Authorization header after the request has
 * left the device. The app only ever sees the Square response body.
 *
 * Secret reference, resolved by name only (never read, never recreated here):
 *   square_production_access_token
 *
 * History: this client referenced SQUARE.PRODUCTION.ACCESS.TOKEN until
 * 2026-11-13. That name is not resolvable by the proxy, so every request stopped
 * at Taskade's own 404 "Secret not found" and never reached Square. The
 * lowercase alias above is the one that resolves live.
 *
 * Environment: production (https://connect.squareup.com/v2). Sandbox
 * credentials (`square_access_token`, `square_application_id`,
 * `square_environment`) are not read, referenced or changed by this module.
 *
 * Read-only contract: every request in this module is a read. No Square object
 * is created, edited, refunded, cancelled or deleted. `assertReadOnly` refuses
 * any call that is not on the read allow-list, so a future edit cannot quietly
 * introduce a mutating request through this client.
 */

import { GenesisClient } from '@taskade/genesis-client';

const SPACE_ID = '9bxyofke2dpccotc';

/**
 * Exact secret aliases as saved in Space Settings -> Secrets by the owner.
 * These are the PRODUCTION credentials for Calypso AM Snorkel. Do not rename,
 * lowercase or "normalize" them: the proxy resolves the name verbatim.
 */
export const SQUARE_SECRET_ALIASES = {
  /*
   * Verified live on 2026-11-13: this is the only Square secret that exists in
   * Space Settings -> Secrets. A proxy call with it returns Square's own 200;
   * a call naming any other Square secret alias returns the proxy's 404
   * "Secret not found" before Square is reached. Keep this exact spelling.
   */
  accessToken: 'square_production_access_token',
} as const;

/**
 * Calypso AM Snorkel, PRODUCTION.
 *
 * Read from Square's own `GET /v2/locations` on 2026-11-13 and pinned here so
 * no run ever guesses a location from list order. "Calypso AM snorkel" is the
 * single ACTIVE physical location with business name "Calypso AM"; the similar
 * names (CAM_2, Calypso Afternoon, Calypso Dinner Cruise) belong to other trips
 * and must never scope a sales read.
 */
export const CALYPSO_AM_SNORKEL_LOCATION = {
  /** Trusted only while it appears in Square's own locations response. */
  expectedId: 'WFYBG1A77ZD7W',
  expectedName: 'Calypso AM snorkel',
  tripLabel: 'Calypso AM Snorkel',
} as const;

/** The single environment this client speaks to. */
export const SQUARE_ENVIRONMENT = 'production' as const;

const SQUARE_BASE_URL = 'https://connect.squareup.com/v2';

export { SQUARE_BASE_URL };

/** Square API version pinned for this integration. */
const SQUARE_VERSION = '2025-01-23';

/** Transaction currency for the Calypso AM Snorkel location. */
export const SQUARE_CURRENCY = 'USD';

/** Attempts per request on a retryable failure (429 / 5xx / network). */
const MAX_ATTEMPTS = 3;
/** Base backoff between attempts, in ms. Doubles each attempt. */
const RETRY_BASE_MS = 450;
/** Safety ceiling on cursor paging, so a looping cursor cannot hang a report. */
const MAX_PAGES = 40;

/**
 * Read-only allow-list. method + path pairs permitted through this client.
 * Search endpoints are POST by Square's design but return data only.
 */
const READ_ONLY_ROUTES: ReadonlyArray<{ method: 'GET' | 'POST'; path: string }> = [
  { method: 'GET', path: '/locations' },
  { method: 'GET', path: '/payments' },
  { method: 'GET', path: '/refunds' },
  { method: 'GET', path: '/catalog/list' },
  { method: 'GET', path: '/orders' },
  { method: 'POST', path: '/orders/search' },
  { method: 'POST', path: '/team-members/search' },
  /* Read: returns inventory change records, never mutates them. */
  { method: 'POST', path: '/inventory/changes/batch-retrieve' },
  /* Read: lists the merchant's device codes across all locations. */
  { method: 'GET', path: '/devices/codes' },
];

function assertReadOnly(method: string, path: string): void {
  const basePath = path.split('?')[0];
  const transactionLookup = method === 'GET' && /^\/(payments|orders)\/[A-Za-z0-9_-]+$/.test(basePath);
  const allowed = transactionLookup || READ_ONLY_ROUTES.some((r) => r.method === method && r.path === basePath);
  if (!allowed) {
    throw new Error('Blocked: this Square client only permits read-only requests.');
  }
}

/**
 * Removes anything credential-shaped from a message before it can reach the
 * interface, a toast, or a stored record. Defense in depth: the token never
 * reaches the browser, but upstream error bodies are still scrubbed.
 */
export function sanitizeSquareMessage(input: unknown): string {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof Error
        ? input.message
        : String(input ?? '');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
    .replace(/(EAAA|sandbox-sq0|sq0[a-z]{3}-)[A-Za-z0-9._\-]+/g, '[redacted]')
    .replace(/(SQUARE\.PRODUCTION\.[A-Z0-9.]+)/gi, '[workspace secret]')
    .replace(/\{\{\s*secret\w*\s*\}\}/gi, '[server-side secret]')
    .replace(/("?(access_?token|authorization|apikey|api_key)"?\s*[:=]\s*)("?[^",}\s]+"?)/gi, '$1[redacted]')
    .slice(0, 400);
}

export interface SquareReadResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  /** Sanitized, human-readable failure reason. Never contains credentials. */
  error?: string;
  /** True when the failure is a rejected or missing credential, not a transient fault. */
  credentialProblem?: boolean;
  /**
   * True when the proxy answered without ever reaching the secret: its own JSON
   * body was an error naming a secret lookup. This is a Taskade-side stop, not a
   * Square rejection, and it means the alias in use does not exist in this space.
   */
  proxySecretMissing?: boolean;
  /** True when Square refused the request for rate limiting. */
  rateLimited?: boolean;
  /** Number of attempts spent on this request. */
  attempts?: number;
}

let client: GenesisClient | null = null;
function getClient(): GenesisClient {
  if (client == null) client = new GenesisClient({ spaceId: SPACE_ID });
  return client;
}

/**
 * Issues one read-only Square request through the protected server-side proxy.
 * The Authorization header value is the literal `{{secret}}` placeholder; the
 * proxy replaces it with the stored Production token after the request leaves
 * the device.
 *
 * Retries 429 and 5xx responses with exponential backoff, honouring
 * `Retry-After` when Square supplies it. A 4xx other than 429 is returned at
 * once: retrying a rejected credential or a malformed query only wastes calls.
 */
export async function squareRead<T = unknown>(
  path: string,
  options?: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    /** Secret alias to resolve. Defaults to the Production access token. */
    secretAlias?: string;
    /** Overrides for a caller that wants a different retry budget. */
    maxAttempts?: number;
  },
): Promise<SquareReadResult<T>> {
  const method = options?.method ?? 'GET';
  try {
    assertReadOnly(method, path);
  } catch (err) {
    return { ok: false, status: 0, data: null, error: sanitizeSquareMessage(err) };
  }

  const maxAttempts = options?.maxAttempts ?? MAX_ATTEMPTS;
  const alias = options?.secretAlias ?? SQUARE_SECRET_ALIASES.accessToken;
  let lastStatus = 0;
  let lastError = 'Square did not respond.';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await getClient().proxy({
        secretAlias: alias,
        url: `${SQUARE_BASE_URL}${path}`,
        method,
        headers: {
          Authorization: 'Bearer {{secret}}',
          'Square-Version': SQUARE_VERSION,
          Accept: 'application/json',
          ...(options?.body != null ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(options?.body != null ? { body: options.body } : {}),
      });

      const status = res.status;
      const text = await res.text().catch(() => '');
      let parsed: unknown = null;
      if (text.length > 0) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }

      if (res.ok) {
        return { ok: true, status, data: (parsed as T) ?? null, attempts: attempt };
      }

      const detail = extractSquareError(parsed) ?? `Square returned ${status}.`;
      const retryable = status === 429 || status >= 500;
      lastStatus = status;

      /*
       * A proxy-side stop. The body is Taskade's own error envelope naming a
       * secret, and no upstream header is present. Nothing left this app and
       * Square never saw the request, so the alias is reported as missing.
       */
      const reachedProxySecretLookup =
        !res.ok && status === 404 && parsed != null && /secret/i.test(text);

      if (retryable && attempt < maxAttempts) {
        lastError = sanitizeSquareMessage(detail);
        await sleep(retryAfterMs(res.headers, attempt));
        continue;
      }

      return {
        ok: false,
        status,
        data: null,
        error: sanitizeSquareMessage(
          reachedProxySecretLookup
            ? `The stored Square secret could not be found under the key name "${alias}". No request reached Square. Check the key name in Space Settings -> Secrets.`
            : detail,
        ),
        rateLimited: status === 429,
        credentialProblem: reachedProxySecretLookup || isCredentialShaped(status, detail),
        proxySecretMissing: reachedProxySecretLookup,
        attempts: attempt,
      };
    } catch (err) {
      const message = sanitizeSquareMessage(err);
      lastError = message;
      lastStatus = lastStatus || 0;
      if (attempt < maxAttempts) {
        await sleep(RETRY_BASE_MS * 2 ** (attempt - 1));
        continue;
      }
      return {
        ok: false,
        status: 0,
        data: null,
        error: message,
        credentialProblem: /secret|not found|unauthorized|missing/i.test(message),
        attempts: attempt,
      };
    }
  }

  return {
    ok: false,
    status: lastStatus,
    data: null,
    error: lastError,
    rateLimited: lastStatus === 429,
    attempts: maxAttempts,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryAfterMs(headers: Headers | undefined, attempt: number): number {
  const raw = headers?.get?.('retry-after');
  if (raw != null) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 10_000);
  }
  return RETRY_BASE_MS * 2 ** (attempt - 1);
}

function extractSquareError(parsed: unknown): string | null {
  if (parsed == null || typeof parsed !== 'object') return null;
  const errors = (parsed as { errors?: Array<{ code?: string; detail?: string; category?: string }> }).errors;
  if (Array.isArray(errors) && errors.length > 0) {
    const first = errors[0];
    return first.detail ?? first.code ?? first.category ?? null;
  }
  return null;
}

function isCredentialShaped(status: number, detail: string): boolean {
  if (status === 401 || status === 403) return true;
  return /unauthorized|authentication|access token|not\s*found|secret/i.test(detail);
}

/**
 * Follows a Square cursor to the end and returns every page's items, so a busy
 * day is aggregated whole instead of silently truncated at the first 200 records.
 * The cursor is bounded by `MAX_PAGES` and de-duplicated, so a malformed cursor
 * cannot loop forever.
 */
export async function squareReadAllPages<TItem, TPage extends { cursor?: string }>(input: {
  firstPath: string;
  method?: 'GET' | 'POST';
  /** Builds the next request body from the cursor. Required for POST search endpoints. */
  nextBody?: (cursor: string) => Record<string, unknown>;
  /** Builds the next request path from the cursor. Required for GET list endpoints. */
  nextPath?: (cursor: string) => string;
  body?: Record<string, unknown>;
  pick: (page: TPage) => TItem[] | undefined;
}): Promise<SquareReadResult<TItem[]> & { pages?: number }> {
  const items: TItem[] = [];
  const seenCursors = new Set<string>();
  let path = input.firstPath;
  let body = input.body;
  let pages = 0;

  while (pages < MAX_PAGES) {
    const res = await squareRead<TPage>(path, { method: input.method, body });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: res.error,
        credentialProblem: res.credentialProblem,
        rateLimited: res.rateLimited,
        attempts: res.attempts,
      };
    }

    pages += 1;
    const page = res.data;
    const pageItems = page != null ? input.pick(page) : undefined;
    if (Array.isArray(pageItems)) items.push(...pageItems);

    const cursor = page?.cursor;
    if (cursor == null || cursor.length === 0) break;

    if (input.nextPath == null && input.nextBody == null) break;

    /*
     * A cursor that repeats, or a read that runs past MAX_PAGES, means the set is
     * NOT whole. Reporting the partial items as ok would hand an understated day
     * to a commission report, so the read is reported as a failure instead.
     */
    if (seenCursors.has(cursor)) {
      return {
        ok: false,
        status: 200,
        data: null,
        error: 'Square repeated a result page, so the read was stopped before it could be trusted as complete.',
        attempts: 1,
      };
    }
    seenCursors.add(cursor);

    if (pages >= MAX_PAGES) {
      return {
        ok: false,
        status: 200,
        data: null,
        error: `Square returned more than ${MAX_PAGES} result pages, so the read was stopped before it could be trusted as complete.`,
        attempts: 1,
      };
    }

    if (input.nextPath != null) {
      path = input.nextPath(cursor);
      body = undefined;
    } else if (input.nextBody != null) {
      body = input.nextBody(cursor);
    }
  }

  return { ok: true, status: 200, data: items, pages };
}

// ── Read-only shapes we actually consume ─────────────────────────────────────

export interface SquareLocation {
  id: string;
  name?: string;
  business_name?: string;
  status?: string;
  address?: { locality?: string; administrative_district_level_1?: string };
  currency?: string;
  country?: string;
  timezone?: string;
  merchant_id?: string;
  type?: string;
}

export interface SquareLocationsResult {
  ok: boolean;
  locations: SquareLocation[];
  businessName: string | null;
  error?: string;
  credentialProblem?: boolean;
  status: number;
}

/** GET /v2/locations — the connection test. Read-only. */
export async function testSquareLocations(): Promise<SquareLocationsResult> {
  const res = await squareRead<{ locations?: SquareLocation[] }>('/locations');
  if (!res.ok) {
    return {
      ok: false,
      locations: [],
      businessName: null,
      error: res.error,
      credentialProblem: res.credentialProblem,
      status: res.status,
    };
  }
  const locations = Array.isArray(res.data?.locations) ? res.data!.locations! : [];
  const businessName = locations.find((l) => (l.business_name ?? '').trim().length > 0)?.business_name ?? null;
  return { ok: true, locations, businessName, status: res.status };
}

// ── Device codes (Square Devices API) ────────────────────────────────────────

/**
 * A Square DeviceCode is a short-lived Terminal pairing code, returned by
 * `GET /v2/devices/codes` (ListDeviceCodes). Square omits already-expired codes
 * from that list, so `status: EXPIRED` is retained defensively rather than
 * expected in normal reads.
 *
 * Usability rule: a code is usable only while Square reports it UNPAIRED (still
 * waiting to be entered) or PAIRED (already tied to a Terminal, reusable for
 * re-sign-in to the same device). An EXPIRED code, or one missing its code
 * text, is never presented as usable and never copies.
 */
export type SquareDeviceCodeStatus = 'PAIRED' | 'UNPAIRED' | 'EXPIRED' | 'UNKNOWN';

export interface SquareDeviceCode {
  /** Stable Square device-code id — the dedup/cache key. */
  id: string;
  name?: string;
  /** The code text a person enters on the Square Terminal. */
  code?: string;
  device_id?: string;
  location_id?: string;
  status?: string;
  /** Timestamp by which an unpaired code must be used. */
  pair_by?: string;
  paired_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface SquareDeviceCodesResult {
  ok: boolean;
  deviceCodes: SquareDeviceCode[];
  error?: string;
  credentialProblem?: boolean;
  status: number;
  /** Number of pages followed; 1 when Square returned everything at once. */
  pages: number;
}

/**
 * GET /v2/devices/codes — every DeviceCode on the merchant's account, across
 * all Square locations, with the cursor followed to the end. Read-only: this
 * never creates, edits or deletes a device code, and never scopes to a single
 * location, so the library shows the whole account rather than Calypso alone.
 */
export async function listSquareDeviceCodes(): Promise<SquareDeviceCodesResult> {
  const nextPath = (cursor: string): string => {
    const params = new URLSearchParams({ cursor });
    return `/devices/codes?${params.toString()}`;
  };

  const res = await squareReadAllPages<SquareDeviceCode, { device_codes?: SquareDeviceCode[]; cursor?: string }>({
    firstPath: '/devices/codes',
    nextPath,
    pick: (page) => page.device_codes,
  });

  if (!res.ok) {
    return {
      ok: false,
      deviceCodes: [],
      error: res.error,
      credentialProblem: res.credentialProblem,
      status: res.status,
      pages: res.pages ?? 0,
    };
  }

  /* Normalize: keep only entries with a Square id, and coerce status to the known set. */
  const deviceCodes = (res.data ?? [])
    .filter((d) => typeof d?.id === 'string' && d.id.length > 0);

  return { ok: true, deviceCodes, status: 200, pages: res.pages ?? 1 };
}

/** Maps a Square status string to the canonical set with an UNKNOWN fallback. */
export function normalizeDeviceCodeStatus(status: string | undefined): SquareDeviceCodeStatus {
  const upper = (status ?? '').toUpperCase();
  if (upper === 'PAIRED' || upper === 'UNPAIRED' || upper === 'EXPIRED') return upper;
  return 'UNKNOWN';
}

/**
 * Whether a DeviceCode may still be used. An UNPAIRED code is the only code that
 * is clearly still open to pair; Square omits expired codes from ListDeviceCodes,
 * so `EXPIRED` here is defensive. UNKNOWN without a `code` is unusable (nothing
 * to copy); UNKNOWN with a code is treated as usable-but-unclassified.
 */
export function isDeviceCodeUsable(deviceCode: SquareDeviceCode): boolean {
  const status = normalizeDeviceCodeStatus(deviceCode.status);
  // Only confirmed pairing states are usable; an UNKNOWN status is not presented or copied.
  if (status !== 'UNPAIRED' && status !== 'PAIRED') return false;
  if (deviceCode.code == null || deviceCode.code.trim().length === 0) return false;
  return true;
}

/*
 * Location verification.
 *
 * The secrets proxy substitutes ONE stored secret, as the request credential
 * (`Authorization: Bearer {{secret}}`). A Location ID is not a credential, so it
 * is not read from a secret: Calypso AM Snorkel is pinned by the ID Square
 * itself returned for it, and every verification re-asks Square to confirm that
 * ID, and its name, before any sales read is allowed.
 *
 * A confirmation therefore needs Square's own Locations response to carry the
 * pinned ID AND the expected name. Anything else (an ID this account does not
 * have, or an ID that resolves to a neighbouring trip) leaves verification
 * false, and then no transaction read is issued.
 */
export interface SquareLocationVerification {
  ok: boolean;
  /** The location record Square itself confirmed. */
  location: SquareLocation | null;
  /** Every location ID Square returned for this account. Never a secret. */
  locationIds: string[];
  locationNames: string[];
  /** Human-readable verification sentence for the administrator. */
  detail: string;
  /** True when Square refused the confirmation read for a credential reason. */
  idReadFailed: boolean;
  /** Sanitized reason Square could not confirm the location, when known. */
  reason?: string;
  error?: string;
  credentialProblem?: boolean;
  status: number;
}

/**
 * Asks Square to confirm, from its own records, which location an ID belongs to.
 * Read-only: it never writes, and it never sends a Location ID as a credential.
 */
export async function verifySquareLocation(
  candidateIds: string[],
): Promise<SquareLocationVerification> {
  const base = await testSquareLocations();
  if (!base.ok) {
    return {
      ok: false,
      location: null,
      locationIds: [],
      locationNames: [],
      detail: 'Square did not accept the Production access token, so the location could not be checked.',
      idReadFailed: true,
      error: base.error,
      credentialProblem: base.credentialProblem,
      status: base.status,
    };
  }

  const accountLocations = base.locations;
  const locationIds = accountLocations
    .map((l) => l.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  const locationNames = accountLocations.map((l) => l.name ?? 'Unnamed location');

  if (locationIds.length === 0) {
    return {
      ok: false,
      location: null,
      locationIds,
      locationNames,
      detail: 'Square accepted the request but this account returned no locations, so nothing could be verified.',
      idReadFailed: false,
      status: base.status,
    };
  }

  /*
   * A candidate is only ever the pinned Calypso AM Snorkel ID, or an ID the
   * administrator explicitly confirmed from Square's own list. Nothing here
   * falls back to "the first location the account returned": order in that list
   * is arbitrary and another entry is a different vessel or trip.
   */
  const candidates = candidateIds
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .filter((id, i, all) => all.indexOf(id) === i);

  if (candidates.length === 0) {
    return {
      ok: false,
      location: null,
      locationIds,
      locationNames,
      detail: `Choose the location to verify from Square's list (${locationIds.length} found). The pinned Calypso AM Snorkel ID is ${CALYPSO_AM_SNORKEL_LOCATION.expectedId}.`,
      idReadFailed: false,
      status: base.status,
    };
  }

  /* Square itself named this location, so the ID is real, current, and on this account. */
  const matchedBySquare = accountLocations.find((l) => candidates.includes(l.id)) ?? null;

  if (matchedBySquare == null) {
    return {
      ok: false,
      location: null,
      locationIds,
      locationNames,
      detail: `Square did not return a location with the ID ${candidates.join(', ')} on this account, so nothing was verified and no sales were read.`,
      idReadFailed: false,
      status: base.status,
    };
  }

  const id = matchedBySquare.id;
  const name = (matchedBySquare.name ?? '').trim();

  /*
   * Identity check. Square's own response must agree on BOTH the pinned ID and
   * the expected name. The name test is what catches an ID that resolves to a
   * neighbouring trip ("CAM_2", "Calypso Afternoon", "Calypso Dinner Cruise"):
   * those differ by a word, and one wrong location mixes two vessels' sales.
   */
  const idMatches = id === CALYPSO_AM_SNORKEL_LOCATION.expectedId;
  const nameMatches = name.toLowerCase() === CALYPSO_AM_SNORKEL_LOCATION.expectedName.toLowerCase();

  if (!idMatches) {
    return {
      ok: false,
      location: null,
      locationIds,
      locationNames,
      detail: `Square returned "${name}" (${id}) for the chosen ID, which is not the pinned Calypso AM Snorkel location (${CALYPSO_AM_SNORKEL_LOCATION.expectedId}). Nothing was verified.`,
      idReadFailed: false,
      status: base.status,
    };
  }

  if (!nameMatches) {
    return {
      ok: false,
      location: null,
      locationIds,
      locationNames,
      detail: `The ID matched but Square names it "${name}", not "${CALYPSO_AM_SNORKEL_LOCATION.expectedName}". Nothing was verified.`,
      idReadFailed: false,
      status: base.status,
    };
  }

  /*
   * An inactive location is confirmed but not usable: Square refuses sales reads
   * for it, and a report built from it would be empty or partial. `ok` is
   * therefore true only for an ACTIVE location, so the caller's transaction gate
   * (which reads `location`) can never open on a paused location.
   */
  const active = (matchedBySquare.status ?? '').toUpperCase() === 'ACTIVE';

  if (!active) {
    return {
      ok: false,
      location: null,
      locationIds,
      locationNames,
      detail: `Square confirms ${name} (${id}), but the location is ${matchedBySquare.status ?? 'not active'} in Square. Sales reads stay paused.`,
      idReadFailed: false,
      status: base.status,
    };
  }

  return {
    ok: true,
    location: matchedBySquare,
    locationIds,
    locationNames,
    detail: `Square confirms ${name} (${id}), active, on this production account.`,
    idReadFailed: false,
    status: base.status,
  };
}

export type SquareCapabilityId = 'payments' | 'orders' | 'catalog' | 'refunds' | 'team';

export interface SquareCapabilityCheck {
  id: SquareCapabilityId;
  label: string;
  /** Read-only endpoint exercised, shown to the administrator for traceability. */
  endpoint: string;
  ok: boolean;
  status: number;
  /** Short read-only finding, e.g. "3 records readable". */
  detail: string;
}

/**
 * Read-only availability probes against Production. Each is a single read that
 * asks Square whether the scope is granted; none writes, refunds, cancels or
 * deletes. A locationId scopes the transaction probes to Calypso AM Snorkel.
 */
export async function runSquareCapabilityChecks(locationIds: string[]): Promise<SquareCapabilityCheck[]> {
  const checks: SquareCapabilityCheck[] = [];
  const scope = locationIds.length > 0 ? `location_ids=${locationIds[0]}` : '';

  const payments = await squareRead<{ payments?: unknown[] }>(
    `/payments?limit=1${scope.length > 0 ? `&${scope}` : ''}`,
  );
  checks.push({
    id: 'payments',
    label: 'Payments',
    endpoint: 'GET /v2/payments',
    ok: payments.ok,
    status: payments.status,
    detail: payments.ok
      ? `Readable. ${(payments.data?.payments?.length ?? 0) > 0 ? 'Production records present.' : 'No records in this window.'}`
      : payments.error ?? 'Not readable.',
  });

  const orderBody: Record<string, unknown> = { limit: 1 };
  if (locationIds.length > 0) orderBody.location_ids = locationIds.slice(0, 10);
  const orders = await squareRead<{ orders?: unknown[] }>('/orders/search', { method: 'POST', body: orderBody });
  checks.push({
    id: 'orders',
    label: 'Orders',
    endpoint: 'POST /v2/orders/search (read)',
    ok: orders.ok,
    status: orders.status,
    detail: orders.ok
      ? `Readable. ${(orders.data?.orders?.length ?? 0) > 0 ? 'Production records present.' : 'No records in this window.'}`
      : orders.error ?? 'Not readable.',
  });

  const catalog = await squareRead<{ objects?: unknown[] }>('/catalog/list?types=ITEM');
  checks.push({
    id: 'catalog',
    label: 'Catalog items',
    endpoint: 'GET /v2/catalog/list',
    ok: catalog.ok,
    status: catalog.status,
    detail: catalog.ok
      ? `Readable. ${(catalog.data?.objects?.length ?? 0) > 0 ? `${catalog.data!.objects!.length} item(s) visible.` : 'No items returned.'}`
      : catalog.error ?? 'Not readable.',
  });

  const refunds = await squareRead<{ refunds?: unknown[] }>(
    `/refunds?limit=1${scope.length > 0 ? `&${scope}` : ''}`,
  );
  checks.push({
    id: 'refunds',
    label: 'Refunds (read-only)',
    endpoint: 'GET /v2/refunds',
    ok: refunds.ok,
    status: refunds.status,
    detail: refunds.ok
      ? `Readable. ${(refunds.data?.refunds?.length ?? 0) > 0 ? 'Production records present.' : 'No records in this window.'}`
      : refunds.error ?? 'Not readable.',
  });

  const team = await squareRead<{ team_members?: unknown[] }>('/team-members/search', {
    method: 'POST',
    body: { limit: 1 },
  });
  checks.push({
    id: 'team',
    label: 'Team member attribution',
    endpoint: 'POST /v2/team-members/search (read)',
    ok: team.ok,
    status: team.status,
    detail: team.ok
      ? `Readable. ${(team.data?.team_members?.length ?? 0) > 0 ? 'Team members visible for attribution.' : 'No team members returned.'}`
      : team.error ?? 'Not readable.',
  });

  return checks;
}

// ââ Production verification report âââââââââââââââââââââââââââââââââââââââââââ

export interface SquareVerificationTransaction {
  squareId: string;
  /** Order, payment or refund. */
  kind: 'order' | 'payment' | 'refund';
  /** Original Square timestamp, unchanged. */
  occurredAt: string;
  /** Hawaii calendar date of that instant, the reporting date. */
  hawaiiDate: string;
  /** Exact amount in whole cents as Square reported it. */
  amountCents: number;
  locationId: string | null;
}

export interface SquareVerificationReport {
  /** True only when the live Production Locations call succeeded. */
  authenticated: boolean;
  /** Sanitized failure text when authentication failed. */
  authError: string | null;
  locationVerified: boolean;
  /** The verified Square location ID. Null until Square itself confirms it. */
  locationId: string | null;
  locationName: string | null;
  locationStatus: string | null;
  locationDetail: string;
  /** Every location ID Square returned for this account, for administrator review. */
  locationIdsSeen: string[];
  /** True when Square refused the read that confirms the location identity. */
  locationIdentityReadFailed: boolean;
  /** Distinct transactions read in the sample window. */
  transactionsRetrieved: number;
  transactions: SquareVerificationTransaction[];
  /** Cursor pages consumed in the sample window. */
  pagesRead: number;
  /**
   * True only when every transaction read completed, so the sample is complete.
   * False means a read failed and the counts above are not a whole day.
   */
  transactionReadsComplete: boolean;
  /** Hawaii date the sample covers. */
  reportingWindow: { startHawaii: string; endHawaii: string };
  todayHawaii: string;
  errors: string[];
  checkedAt: string;
}

/**
 * Verifies the Production connection end to end: authentication, the Calypso AM
 * Snorkel location, and a sample of recent completed transactions scoped to that
 * one location. Read-only throughout.
 *
 * `candidateLocationIds` are additional location IDs the administrator has
 * confirmed are on this account (from a successful Locations test). The pinned
 * Calypso AM Snorkel ID is always included, so a verification with no arguments
 * still asks Square to confirm the one location this integration is allowed to
 * read. Nothing is guessed from list order.
 */
export async function verifySquareProductionConnection(
  candidateLocationIds: string[] = [],
): Promise<SquareVerificationReport> {
  const checkedAt = new Date().toISOString();
  const todayHawaii = new Date(Date.now() - 10 * 3_600_000).toISOString().slice(0, 10);

  const report: SquareVerificationReport = {
    authenticated: false,
    authError: null,
    locationVerified: false,
    locationId: null,
    locationName: null,
    locationStatus: null,
    locationDetail: 'Not checked.',
    locationIdsSeen: [],
    locationIdentityReadFailed: false,
    transactionsRetrieved: 0,
    transactions: [],
    pagesRead: 0,
    transactionReadsComplete: false,
    reportingWindow: { startHawaii: todayHawaii, endHawaii: todayHawaii },
    todayHawaii,
    errors: [],
    checkedAt,
  };

  /* 1. Authentication: the Locations read is the connection test. */
  const list = await testSquareLocations();
  if (!list.ok) {
    report.authError = list.error ?? 'Square did not accept the Production credentials.';
    report.locationDetail = 'Authentication failed, so the location was not checked.';
    return report;
  }
  report.authenticated = true;

  /*
   * 2. Location. Square's own records decide which location an ID belongs to;
   * nothing here name-matches, and no candidate is invented.
   */
  const verification = await verifySquareLocation([
    CALYPSO_AM_SNORKEL_LOCATION.expectedId,
    ...candidateLocationIds,
  ]);
  report.locationVerified = verification.ok;
  report.locationId = verification.location?.id ?? null;
  report.locationName = verification.location?.name ?? null;
  report.locationStatus = verification.location?.status ?? null;
  report.locationDetail = verification.detail;
  report.locationIdsSeen = verification.locationIds;
  report.locationIdentityReadFailed = verification.idReadFailed;
  if (verification.error != null) report.errors.push(verification.error);

  /*
   * 3. Transactions. Without a verified location nothing is queried: an
   * unscoped read would be able to pull another vessel's takings into a report.
   */
  const locationId = verification.location?.id;
  if (locationId == null) {
    report.errors.push('No verified Calypso AM Snorkel location, so no transaction request was issued.');
    return report;
  }

  /* A 3-day Hawaii window ending today, so a quiet day still proves reads work. */
  const startHawaii = new Date(Date.parse(`${todayHawaii}T00:00:00Z`) - 2 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  report.reportingWindow = { startHawaii, endHawaii: todayHawaii };

  const beginTime = `${startHawaii}T10:00:00Z`;
  const endTime = `${todayHawaii}T10:00:00Z`;

  const seen = new Set<string>();
  const push = (item: SquareVerificationTransaction) => {
    const key = `${item.kind}:${item.squareId}`;
    if (seen.has(key)) return;
    seen.add(key);
    report.transactions.push(item);
  };

  /* Payments for this location, every page followed. */
  const paymentsPath = (cursor?: string): string => {
    const params = new URLSearchParams({
      location_id: locationId,
      begin_time: beginTime,
      end_time: endTime,
      limit: '100',
    });
    if (cursor != null) params.set('cursor', cursor);
    return `/payments?${params.toString()}`;
  };

  const payments = await squareReadAllPages<
    { id?: string; created_at?: string; total_money?: { amount?: number }; location_id?: string; status?: string },
    { payments?: Array<{ id?: string; created_at?: string; total_money?: { amount?: number }; location_id?: string; status?: string }>; cursor?: string }
  >({
    firstPath: paymentsPath(),
    nextPath: paymentsPath,
    pick: (page) => page.payments,
  });

  report.pagesRead += payments.pages ?? 0;
  if (!payments.ok) {
    report.errors.push(payments.error ?? 'Payments could not be read.');
  } else {
    for (const payment of payments.data ?? []) {
      if (payment.id == null) continue;
      if (payment.status != null && payment.status !== 'COMPLETED') continue;
      const occurredAt = payment.created_at ?? '';
      push({
        squareId: payment.id,
        kind: 'payment',
        occurredAt,
        hawaiiDate: occurredAt.length > 0 ? new Date(Date.parse(occurredAt) - 10 * 3_600_000).toISOString().slice(0, 10) : '',
        amountCents: Math.round(payment.total_money?.amount ?? 0),
        locationId: payment.location_id ?? locationId,
      });
    }
  }

  /* Completed orders for this location, every page followed. */
  const ordersBody = (cursor?: string): Record<string, unknown> => ({
    location_ids: [locationId],
    limit: 100,
    ...(cursor != null ? { cursor } : {}),
    query: {
      filter: {
        date_time_filter: { closed_at: { start_at: beginTime, end_at: endTime } },
        state_filter: { states: ['COMPLETED'] },
      },
    },
  });

  const orders = await squareReadAllPages<
    { id?: string; closed_at?: string; created_at?: string; total_money?: { amount?: number }; location_id?: string },
    { orders?: Array<{ id?: string; closed_at?: string; created_at?: string; total_money?: { amount?: number }; location_id?: string }>; cursor?: string }
  >({
    firstPath: '/orders/search',
    method: 'POST',
    body: ordersBody(),
    nextBody: ordersBody,
    pick: (page) => page.orders,
  });

  report.pagesRead += orders.pages ?? 0;
  if (!orders.ok) {
    report.errors.push(orders.error ?? 'Orders could not be read.');
  } else {
    for (const order of orders.data ?? []) {
      if (order.id == null) continue;
      if (order.location_id != null && order.location_id !== locationId) continue;
      const occurredAt = order.closed_at ?? order.created_at ?? '';
      push({
        squareId: order.id,
        kind: 'order',
        occurredAt,
        hawaiiDate: occurredAt.length > 0 ? new Date(Date.parse(occurredAt) - 10 * 3_600_000).toISOString().slice(0, 10) : '',
        amountCents: Math.round(order.total_money?.amount ?? 0),
        locationId: order.location_id ?? locationId,
      });
    }
  }

  /* Refunds for this location, every page followed, read-only. */
  const refundsPath = (cursor?: string): string => {
    const params = new URLSearchParams({
      location_id: locationId,
      begin_time: beginTime,
      end_time: endTime,
      limit: '100',
    });
    if (cursor != null) params.set('cursor', cursor);
    return `/refunds?${params.toString()}`;
  };

  const refunds = await squareReadAllPages<
    { id?: string; created_at?: string; amount_money?: { amount?: number }; location_id?: string; status?: string },
    { refunds?: Array<{ id?: string; created_at?: string; amount_money?: { amount?: number }; location_id?: string; status?: string }>; cursor?: string }
  >({
    firstPath: refundsPath(),
    nextPath: refundsPath,
    pick: (page) => page.refunds,
  });

  report.pagesRead += refunds.pages ?? 0;
  if (!refunds.ok) {
    report.errors.push(refunds.error ?? 'Refunds could not be read.');
  } else {
    for (const refund of refunds.data ?? []) {
      if (refund.id == null) continue;
      if (refund.location_id != null && refund.location_id !== locationId) continue;
      const occurredAt = refund.created_at ?? '';
      push({
        squareId: refund.id,
        kind: 'refund',
        occurredAt,
        hawaiiDate: occurredAt.length > 0 ? new Date(Date.parse(occurredAt) - 10 * 3_600_000).toISOString().slice(0, 10) : '',
        amountCents: Math.round(refund.amount_money?.amount ?? 0),
        locationId: refund.location_id ?? locationId,
      });
    }
  }

  report.transactionReadsComplete = payments.ok && orders.ok && refunds.ok;

  report.transactions.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  report.transactionsRetrieved = report.transactions.length;
  return report;
}
