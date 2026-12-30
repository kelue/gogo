jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import {
  ApiClientError,
  IdempotencyKeyManager,
  apiFetch,
  setUnauthorizedHandler,
} from '../apiClient';

const mockGetItemAsync = SecureStore.getItemAsync as jest.MockedFunction<
  typeof SecureStore.getItemAsync
>;
const mockDeleteItemAsync = SecureStore.deleteItemAsync as jest.MockedFunction<
  typeof SecureStore.deleteItemAsync
>;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('apiClient', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    setUnauthorizedHandler(null);
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('idempotency_key_reused_until_cleared', () => {
    const manager = new IdempotencyKeyManager();

    const first = manager.getOrCreate('book-ride');
    const second = manager.getOrCreate('book-ride');

    expect(first).toMatch(UUID_REGEX);
    expect(second).toBe(first);

    manager.clear('book-ride');
    const third = manager.getOrCreate('book-ride');

    expect(third).toMatch(UUID_REGEX);
    expect(third).not.toBe(first);
  });

  it('api_client_attaches_bearer_and_parses_error_envelope', async () => {
    mockGetItemAsync.mockResolvedValueOnce('jwt-token-123');
    const fetchMock = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 409,
      statusText: 'Conflict',
      text: async () =>
        JSON.stringify({
          error: {
            code: 'ALREADY_PAID',
            message: 'Already paid',
            active_ride_id: 'ride-99',
          },
        }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let caught: unknown;
    try {
      await apiFetch('/api/v1/rides/abc/pay', {
        method: 'POST',
        idempotencyKey: 'idem-123',
        body: JSON.stringify({ method: 'cash' }),
      });
    } catch (err) {
      caught = err;
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://10.0.2.2:5150/api/v1/rides/abc/pay');
    const headers = init.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer jwt-token-123');
    expect(headers.get('Idempotency-Key')).toBe('idem-123');
    expect(headers.get('Content-Type')).toBe('application/json');

    expect(caught).toBeInstanceOf(ApiClientError);
    const apiErr = caught as ApiClientError;
    expect(apiErr.status).toBe(409);
    expect(apiErr.code).toBe('ALREADY_PAID');
    expect(apiErr.message).toBe('Already paid');
    expect(apiErr.data).toEqual({ active_ride_id: 'ride-99' });
  });

  it('unauthorized_triggers_session_reset', async () => {
    mockGetItemAsync.mockResolvedValue('expired-token');
    mockDeleteItemAsync.mockResolvedValue(undefined);
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () =>
        JSON.stringify({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Invalid or expired authentication token',
          },
        }),
    }) as unknown as typeof fetch;

    await expect(apiFetch('/api/v1/me')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(mockDeleteItemAsync).toHaveBeenCalledTimes(1);

    // Unauthenticated requests with skipAuth must not trigger session reset.
    await expect(
      apiFetch('/api/v1/auth/otp/verify', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          channel: 'phone',
          identifier: '+2348012345678',
          code: '0000',
        }),
      }),
    ).rejects.toBeInstanceOf(ApiClientError);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(mockDeleteItemAsync).toHaveBeenCalledTimes(1);
  });

  it('maps_dropped_response_body_to_network_error', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => {
        throw new TypeError('network stream interrupted');
      },
    }) as unknown as typeof fetch;

    await expect(apiFetch('/api/v1/health', { skipAuth: true })).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });
});
