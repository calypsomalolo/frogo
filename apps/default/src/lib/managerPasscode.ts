/**
 * Manager passcode verification for admin-only surfaces.
 *
 * Same 4-digit Manager View passcode used elsewhere in Frogo. Only the SHA-256
 * hash is present in source; the passcode itself is never stored.
 */

const MANAGER_PASSCODE_HASH = 'c857613e57db97455e0f2f8107279f287b2f29bc4b5d4bd61e2ff53acc3c0d69';

export async function verifyManagerPasscode(pin: string): Promise<boolean> {
  if (pin.length !== 4) return false;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
  const hash = Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hash === MANAGER_PASSCODE_HASH;
}
