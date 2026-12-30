import { clearStoredToken, getStoredToken } from './authStorage';
import type { ApiErrorEnvelope } from './types';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL?.trim() || 'http://10.0.2.2:5150'
).replace(/\/+$/, '');

export type ApiFetchOptions = RequestInit & {
  idempotencyKey?: string;
  skipAuth?: boolean;
};

export type UnauthorizedHandler = () => void | Promise<void>;

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly data?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.data = data;
    Object.setPrototypeOf(this, ApiClientError.prototype);
  }
}

function generateUuidV4(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Keeps a stable UUID per logical mutation scope across retries/double-taps
 * and clears it only after success or explicit user reset.
 */
export class IdempotencyKeyManager {
  private readonly keys = new Map<string, string>();

  getOrCreate(scope: string): string {
    const existing = this.keys.get(scope);
    if (existing) {
      return existing;
    }
    const created = generateUuidV4();
    this.keys.set(scope, created);
    return created;
  }

  clear(scope: string): void {
    this.keys.delete(scope);
  }

  clearAll(): void {
    this.keys.clear();
  }
}

export const idempotencyKeys = new IdempotencyKeyManager();

let unauthorizedHandler: UnauthorizedHandler | null = null;
let unauthorizedInFlight: Promise<void> | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

async function handleUnauthorized(): Promise<void> {
  if (!unauthorizedInFlight) {
    unauthorizedInFlight = (async () => {
      try {
        await clearStoredToken();
      } finally {
        await unauthorizedHandler?.();
      }
    })().finally(() => {
      unauthorizedInFlight = null;
    });
  }
  await unauthorizedInFlight;
}

function buildUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const baseUrl = (process.env.EXPO_PUBLIC_API_URL?.trim() || API_BASE_URL).replace(/\/+$/, '');
  return `${baseUrl}${normalizedPath}`;
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const error = (value as Record<string, unknown>).error;
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const errObj = error as Record<string, unknown>;
  return typeof errObj.code === 'string' && typeof errObj.message === 'string';
}

function parseErrorResponse(
  status: number,
  statusText: string,
  rawBody: string,
): ApiClientError {
  if (rawBody) {
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (isErrorEnvelope(parsed)) {
        const { code, message, ...rest } = parsed.error;
        const data = Object.keys(rest).length > 0 ? rest : undefined;
        return new ApiClientError(status, code, message, data);
      }
    } catch {
      // Fall through to plain-text error synthesis.
    }
  }
  const fallbackMessage = rawBody.trim() || statusText || 'Request failed';
  return new ApiClientError(status, `HTTP_${status}`, fallbackMessage);
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { idempotencyKey, skipAuth = false, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  const isFormData = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  if (rest.body !== undefined && rest.body !== null && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }

  if (!skipAuth && !headers.has('Authorization')) {
    const token = await getStoredToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let response: Response;
  let rawBody: string;
  try {
    response = await fetch(buildUrl(path), { ...rest, headers });
    rawBody = await response.text();
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the server. Please check your connection and try again.',
    );
  }

  if (!response.ok) {
    const apiError = parseErrorResponse(response.status, response.statusText, rawBody);
    if (response.status === 401 && !skipAuth) {
      await handleUnauthorized();
    }
    throw apiError;
  }

  if (response.status === 204 || !rawBody.trim()) {
    return undefined as T;
  }

  try {
    return JSON.parse(rawBody) as T;
  } catch {
    throw new ApiClientError(
      response.status,
      'INVALID_JSON',
      'Received an unexpected response from the server.',
    );
  }
}
