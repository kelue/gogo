const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_ALPHABET.length; i++) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}

/**
 * Pure JS base64 decoder returning a Uint8Array (compatible with Hermes and Jest
 * without relying on Node's Buffer global). Strips optional data-URI prefixes
 * and ASCII whitespace.
 */
export function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const withoutPrefix = base64.replace(/^data:[^;,]+;base64,/i, '');
  const cleaned = withoutPrefix.replace(/\s+/g, '');
  if (!cleaned) {
    return new Uint8Array(0);
  }
  if (cleaned.length % 4 !== 0) {
    throw new Error('Invalid base64 image data.');
  }

  let padding = 0;
  if (cleaned.endsWith('==')) {
    padding = 2;
  } else if (cleaned.endsWith('=')) {
    padding = 1;
  }

  const outputLength = (cleaned.length / 4) * 3 - padding;
  const output = new Uint8Array(outputLength);

  let outIndex = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = cleaned.charCodeAt(i);
    const c1 = cleaned.charCodeAt(i + 1);
    const c2 = cleaned.charCodeAt(i + 2);
    const c3 = cleaned.charCodeAt(i + 3);

    const b0 = c0 < 128 ? BASE64_LOOKUP[c0] : 255;
    const b1 = c1 < 128 ? BASE64_LOOKUP[c1] : 255;
    const b2 = c2 === 61 ? 0 : c2 < 128 ? BASE64_LOOKUP[c2] : 255;
    const b3 = c3 === 61 ? 0 : c3 < 128 ? BASE64_LOOKUP[c3] : 255;

    if (b0 === 255 || b1 === 255 || b2 === 255 || b3 === 255) {
      throw new Error('Invalid base64 image data.');
    }

    const triple = (b0 << 18) | (b1 << 12) | (b2 << 6) | b3;
    if (outIndex < outputLength) output[outIndex++] = (triple >> 16) & 0xff;
    if (outIndex < outputLength) output[outIndex++] = (triple >> 8) & 0xff;
    if (outIndex < outputLength) output[outIndex++] = triple & 0xff;
  }

  return output;
}

export function resolveAvatarMimeAndFilename(
  mimeType?: string | null,
  fileName?: string | null,
): { mimeType: string; name: string } {
  const normalizedMime =
    mimeType && mimeType.trim().toLowerCase().startsWith('image/')
      ? mimeType.trim().toLowerCase()
      : 'image/jpeg';

  const ext =
    normalizedMime === 'image/png'
      ? 'png'
      : normalizedMime === 'image/webp'
        ? 'webp'
        : 'jpg';

  const trimmedName = fileName?.trim();
  const safeName = trimmedName || `avatar.${ext}`;
  return { mimeType: normalizedMime, name: safeName };
}

export interface AvatarFormDataPart {
  name: string;
  type: string;
  bytes: () => Promise<Uint8Array>;
}

/**
 * Builds multipart FormData compatible with Expo SDK 58's WinterCG `expo/fetch`,
 * which serializes parts exposing `{ name, type, bytes() }` and rejects legacy
 * React Native `{ uri, name, type }` objects.
 */
export function buildAvatarFormData(input: {
  bytes: Uint8Array;
  mimeType?: string | null;
  fileName?: string | null;
}): FormData {
  if (!input.bytes || input.bytes.length === 0) {
    throw new Error('Selected image is empty.');
  }

  const { mimeType, name } = resolveAvatarMimeAndFilename(
    input.mimeType,
    input.fileName,
  );
  const part: AvatarFormDataPart = {
    name,
    type: mimeType,
    bytes: async () => input.bytes,
  };

  const formData = new FormData();
  formData.append('avatar', part as unknown as Blob);
  return formData;
}

/**
 * Computes up to 2 uppercase initials for a user avatar fallback.
 */
export function getUserInitials(fullName?: string | null): string {
  const trimmed = fullName?.trim();
  if (!trimmed) {
    return 'G';
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'G';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  const first = parts[0][0] ?? '';
  const last = parts[parts.length - 1][0] ?? '';
  return `${first}${last}`.toUpperCase() || 'G';
}
