import * as SecureStore from 'expo-secure-store';

const AUTH_TOKEN_KEY = 'gogo_auth_token';

/**
 * Reads the persisted JWT exclusively from expo-secure-store.
 */
export async function getStoredToken(): Promise<string | null> {
  return SecureStore.getItemAsync(AUTH_TOKEN_KEY);
}

/**
 * Writes the JWT exclusively to expo-secure-store.
 */
export async function setStoredToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
}

/**
 * Deletes the persisted JWT from expo-secure-store.
 */
export async function clearStoredToken(): Promise<void> {
  await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
}
