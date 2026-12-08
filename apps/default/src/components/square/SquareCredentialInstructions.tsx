/**
 * Administrator instructions for entering Square credentials securely.
 *
 * This component collects NOTHING. It only tells the administrator which three
 * secrets to create in Space Settings -> Secrets and where each value comes
 * from in the Square Developer Dashboard. No input field here ever touches a
 * credential, by design.
 */

import { CALYPSO_AM_SNORKEL_LOCATION, SQUARE_SECRET_ALIASES } from '@/lib/squareConnection';
import { SquareCard } from './SquareCard';

/*
 * Only the access token is a stored secret. The Application ID and the Location
 * ID are not credentials: they identify no permission and are never sent as one.
 * The Calypso location is pinned from Square's own locations response instead of
 * being read from a secret that does not exist.
 */
const CREDENTIAL_FIELDS = [
  {
    label: 'Square Production Access Token',
    alias: SQUARE_SECRET_ALIASES.accessToken,
    where: 'Square Developer Dashboard, open your production application, Credentials, Production tab',
    note: 'The only Square secret Frogo needs. It is sent as the bearer credential, never in a URL.',
    danger: true,
  },
  {
    label: 'Calypso AM Snorkel Location',
    alias: CALYPSO_AM_SNORKEL_LOCATION.expectedId,
    where: `Confirmed live from Square: "${CALYPSO_AM_SNORKEL_LOCATION.expectedName}", active, Pacific/Honolulu`,
    note: 'Scopes every transaction read to this one location. It is checked against Square before any sales read runs.',
    danger: false,
  },
] as const;

export function SquareCredentialInstructions() {
  return (
    <SquareCard title="Step 1 - Production secrets" subtitle="Space Settings, then Secrets">
      <ol className="space-y-2 text-xs leading-relaxed text-white/60">
        <li>
          <span className="font-semibold text-white/80">1.</span> Frogo needs exactly one secret, saved in{' '}
          <span className="font-semibold text-sky-300">Space Settings, Secrets</span>. Do not create duplicates.
        </li>
        <li>
          <span className="font-semibold text-white/80">2.</span> Check that the key name matches exactly, character for
          character. A different spelling makes every Square request stop before it leaves Taskade.
        </li>
        <li>
          <span className="font-semibold text-white/80">3.</span> Return here and run the verification. Frogo reads the
          secret server-side only.
        </li>
      </ol>

      <div className="mt-4 space-y-3">
        {CREDENTIAL_FIELDS.map(field => (
          <div key={field.alias} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
            <p className="text-[11px] font-bold text-white/85">{field.label}</p>
            <div className="mt-2 space-y-1.5 text-[10.5px] leading-relaxed">
              <p className="text-white/45">
                Secret key: <span className="font-mono font-bold text-sky-300">{field.alias}</span>
              </p>
              <p className="text-white/45">Where to get it: {field.where}</p>
              <p className={field.danger ? 'text-red-300/80' : 'text-amber-300/70'}>{field.note}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-xl border border-red-800/40 bg-red-950/25 px-3 py-2.5">
        <p className="text-[10.5px] leading-relaxed text-red-200/80">
          <strong className="text-red-200">Never</strong> paste the Access Token into Frogo, into an AI chat, or into any
          field in this app. Frogo cannot read the token. It only asks the protected backend to use it on your behalf.
        </p>
      </div>
    </SquareCard>
  );
}
