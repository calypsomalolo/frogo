import { getPlugin, isNativeApp } from './native-bridge';

export interface PushTokenResult {
  value: string;
}

export interface PushDelivery {
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
}

export interface PushRegistrationError {
  error: string;
}

/**
 * Register for remote push notifications and deliver the APNS device token to
 * your backend. The backend must store the token and use it with Apple Push
 * Notification Service (APNS) or a provider such as AWS SNS / Firebase.
 *
 * IMPORTANT: A server-side endpoint that accepts and stores these tokens does
 * not exist in the current Frog OS backend. You must build or configure one
 * before push notifications can be delivered.
 */
export async function registerPushNotifications(
  deliverTokenToBackend: (token: string) => Promise<void>
): Promise<() => void> {
  const noop = () => {};
  if (!isNativeApp()) {
    console.warn('[FrogOS Native] Push notifications are only available in the native app.');
    return noop;
  }

  const plugin = getPlugin<{
    register: () => Promise<void>;
    addListener: (
      eventName: string,
      callback: (result: PushTokenResult | PushRegistrationError) => void
    ) => Promise<{ remove: () => void }>;
  }>('PushNotifications');

  if (!plugin) {
    console.warn('[FrogOS Native] PushNotifications plugin not available.');
    return noop;
  }

  const registrations: Array<{ remove: () => void }> = [];

  const registrationListener = await plugin.addListener('registration', (result) => {
    if ('value' in result && result.value) {
      deliverTokenToBackend(result.value).catch((err) => {
        console.error('[FrogOS Native] Failed to deliver push token:', err);
      });
    }
  });
  registrations.push(registrationListener);

  const errorListener = await plugin.addListener('registrationError', (result) => {
    if ('error' in result) {
      console.error('[FrogOS Native] Push registration error:', result.error);
    }
  });
  registrations.push(errorListener);

  await plugin.register();

  return () => {
    registrations.forEach((listener) => {
      try {
        listener.remove();
      } catch {
        /* noop */
      }
    });
  };
}

/**
 * Listen for incoming push notifications while the app is in the foreground.
 */
export function onPushReceived(handler: (delivery: PushDelivery) => void): () => void {
  if (!isNativeApp()) return () => {};

  const plugin = getPlugin<{
    addListener: (
      eventName: string,
      callback: (delivery: PushDelivery) => void
    ) => Promise<{ remove: () => void }>;
  }>('PushNotifications');

  if (!plugin) return () => {};

  let remove: (() => void) | undefined;
  plugin.addListener('pushNotificationReceived', handler).then((listener) => {
    remove = () => {
      try {
        listener.remove();
      } catch {
        /* noop */
      }
    };
  });

  return () => remove?.();
}

/**
 * Request explicit permission from the user. iOS will show the system prompt.
 */
export async function requestPushPermission(): Promise<void> {
  if (!isNativeApp()) return;
  const plugin = getPlugin<{ requestPermissions: () => Promise<void> }>('PushNotifications');
  await plugin?.requestPermissions();
}
