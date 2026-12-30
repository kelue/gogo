/**
 * Extracts up to 10 national Nigerian digits (stripping optional +234 / 00234 / 234 / leading 0).
 */
export function extractNigerianNationalDigits(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00234')) {
    digits = digits.slice(5);
  } else if (digits.length > 10 && digits.startsWith('234')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

/**
 * Formats national Nigerian digits as "801 234 5678".
 */
export function formatNigerianNationalPhone(raw: string): string {
  const digits = extractNigerianNationalDigits(raw);
  if (digits.length <= 3) {
    return digits;
  }
  if (digits.length <= 6) {
    return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  }
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

/**
 * Validates and normalizes a Nigerian phone input to E.164 (+234XXXXXXXXXX),
 * matching backend/src/common/auth.rs normalize_phone.
 */
export function toE164Nigeria(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const cleaned = trimmed.replace(/[\s\-()]/g, '');
  if (!/^\+?\d+$/.test(cleaned)) {
    return null;
  }

  let national: string;
  if (cleaned.startsWith('+234')) {
    national = cleaned.slice(4);
  } else if (cleaned.startsWith('00234')) {
    national = cleaned.slice(5);
  } else if (cleaned.length === 13 && cleaned.startsWith('234')) {
    national = cleaned.slice(3);
  } else if (cleaned.length === 11 && cleaned.startsWith('0')) {
    national = cleaned.slice(1);
  } else if (cleaned.length === 10 && !cleaned.startsWith('0')) {
    national = cleaned;
  } else {
    return null;
  }

  if (national.length !== 10 || national.startsWith('0')) {
    return null;
  }
  return `+234${national}`;
}

/**
 * Formats "+2348012345678" as "+234 801 234 5678" for display.
 */
export function formatE164ForDisplay(e164: string): string {
  if (e164.startsWith('+234') && e164.length === 14) {
    const national = e164.slice(4);
    return `+234 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
  }
  return e164;
}
