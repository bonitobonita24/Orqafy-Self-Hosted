// Persistent bearer-token store (chunk 3b).
//
// Thin wrapper over expo-secure-store (Keychain / Keystore backed). NATIVE:
// typecheck-only in this environment — never exercised by vitest. All calls are
// wrapped so a missing key / unavailable store degrades to `null` rather than
// throwing, which the AuthContext treats as "signed out".
import * as SecureStore from 'expo-secure-store';

/** SecureStore key for the long-lived mobile session token. */
export const TOKEN_KEY = 'orqafy.mobile.token';

/** Persist the bearer token. */
export async function saveToken(token: string): Promise<void> {
  // AFTER_FIRST_UNLOCK: the token stays readable for background geofence work
  // after a reboot (once the user unlocks once), but is never accessible while
  // the device has never been unlocked — the standard bearer-at-rest posture.
  await SecureStore.setItemAsync(TOKEN_KEY, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
}

/** Read the bearer token, or `null` if absent / unreadable. */
export async function getToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Remove the stored token (sign-out / expiry). */
export async function clearToken(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

/** SecureStore key for the ORQ-74 trusted-device token (one slot: last signed-in user). */
export const DEVICE_TOKEN_KEY = 'orqafy.mobile.deviceToken';

// The device token is NOT a credential: it only lets the server skip the per-network
// (per-IP) login lock for this device. It survives sign-out by design (D-41 / ORQ-74).
// THIS_DEVICE_ONLY: never migrated to another device via backup restore. It is only read
// at a foreground login, so it does not need the bearer's AFTER_FIRST_UNLOCK.

/** Persist the device token (overwrites the previous one). Never throws. */
export async function saveDeviceToken(value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(DEVICE_TOKEN_KEY, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  } catch {
    // Best effort: losing the token only means normal login limits apply.
  }
}

/** Read the device token, or `null` if absent / unreadable. */
export async function getDeviceToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(DEVICE_TOKEN_KEY);
  } catch {
    return null;
  }
}
