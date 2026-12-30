export interface CountryOption {
  iso: string;
  name: string;
  dialCode: string; // e.g. '+234'
  flag: string; // emoji flag
  minDigits: number;
  maxDigits: number;
  placeholder: string;
}

export const SUPPORTED_COUNTRIES: readonly CountryOption[] = [
  {
    iso: 'NG',
    name: 'Nigeria',
    dialCode: '+234',
    flag: '🇳🇬',
    minDigits: 10,
    maxDigits: 10,
    placeholder: '811 391 8452',
  },
  {
    iso: 'GH',
    name: 'Ghana',
    dialCode: '+233',
    flag: '🇬🇭',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '24 123 4567',
  },
  {
    iso: 'KE',
    name: 'Kenya',
    dialCode: '+254',
    flag: '🇰🇪',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '712 345 678',
  },
  {
    iso: 'ZA',
    name: 'South Africa',
    dialCode: '+27',
    flag: '🇿🇦',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '82 123 4567',
  },
  {
    iso: 'GB',
    name: 'United Kingdom',
    dialCode: '+44',
    flag: '🇬🇧',
    minDigits: 10,
    maxDigits: 10,
    placeholder: '7700 900123',
  },
  {
    iso: 'US',
    name: 'United States',
    dialCode: '+1',
    flag: '🇺🇸',
    minDigits: 10,
    maxDigits: 10,
    placeholder: '415 555 2671',
  },
  {
    iso: 'CA',
    name: 'Canada',
    dialCode: '+1',
    flag: '🇨🇦',
    minDigits: 10,
    maxDigits: 10,
    placeholder: '416 555 0199',
  },
  {
    iso: 'DE',
    name: 'Germany',
    dialCode: '+49',
    flag: '🇩🇪',
    minDigits: 10,
    maxDigits: 11,
    placeholder: '151 2345 6789',
  },
  {
    iso: 'FR',
    name: 'France',
    dialCode: '+33',
    flag: '🇫🇷',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '6 12 34 56 78',
  },
  {
    iso: 'NL',
    name: 'Netherlands',
    dialCode: '+31',
    flag: '🇳🇱',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '6 1234 5678',
  },
  {
    iso: 'IE',
    name: 'Ireland',
    dialCode: '+353',
    flag: '🇮🇪',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '85 123 4567',
  },
  {
    iso: 'AE',
    name: 'United Arab Emirates',
    dialCode: '+971',
    flag: '🇦🇪',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '50 123 4567',
  },
  {
    iso: 'IN',
    name: 'India',
    dialCode: '+91',
    flag: '🇮🇳',
    minDigits: 10,
    maxDigits: 10,
    placeholder: '98765 43210',
  },
  {
    iso: 'AU',
    name: 'Australia',
    dialCode: '+61',
    flag: '🇦🇺',
    minDigits: 9,
    maxDigits: 9,
    placeholder: '412 345 678',
  },
  {
    iso: 'EG',
    name: 'Egypt',
    dialCode: '+20',
    flag: '🇪🇬',
    minDigits: 10,
    maxDigits: 10,
    placeholder: '100 123 4567',
  },
];

export const DEFAULT_COUNTRY: CountryOption = SUPPORTED_COUNTRIES[0];

const COUNTRIES_BY_DIAL_CODE_LENGTH = [...SUPPORTED_COUNTRIES].sort(
  (a, b) => b.dialCode.length - a.dialCode.length,
);

/**
 * Extracts national digits for a given country (stripping optional +dialCode /
 * 00dialCode / bare dialCode when total exceeds maxDigits / leading trunk 0).
 */
export function extractNationalDigits(
  raw: string,
  country: CountryOption = DEFAULT_COUNTRY,
): string {
  const trimmed = raw.trim();
  const dialDigits = country.dialCode.slice(1);
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  const hasDoubleZero = digits.startsWith('00');

  if (digits.startsWith(`00${dialDigits}`)) {
    digits = digits.slice(2 + dialDigits.length);
  } else if (hasPlus && digits.startsWith(dialDigits)) {
    digits = digits.slice(dialDigits.length);
  } else if (
    !hasPlus &&
    !hasDoubleZero &&
    digits.length > country.maxDigits &&
    digits.startsWith(dialDigits)
  ) {
    digits = digits.slice(dialDigits.length);
  }

  if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, country.maxDigits);
}

/**
 * Formats national digits for display as "XXX XXX XXXX" (or "XXX XXXX XXXX" for 11 digits).
 */
export function formatNationalPhone(
  raw: string,
  country: CountryOption = DEFAULT_COUNTRY,
): string {
  const digits = extractNationalDigits(raw, country);
  if (digits.length <= 3) {
    return digits;
  }
  if (digits.length <= 6) {
    return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  }
  if (digits.length <= 10) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`;
}

/**
 * Validates and normalizes a phone input for the selected country to E.164,
 * matching backend/src/common/auth.rs normalize_phone.
 */
export function toE164(
  raw: string,
  country: CountryOption = DEFAULT_COUNTRY,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const cleaned = trimmed.replace(/[\s\-()]/g, '');
  if (!/^\+?\d+$/.test(cleaned)) {
    return null;
  }

  const dialDigits = country.dialCode.slice(1);
  let national: string;
  if (cleaned.startsWith(country.dialCode)) {
    national = cleaned.slice(country.dialCode.length);
  } else if (cleaned.startsWith('+')) {
    return null;
  } else if (cleaned.startsWith(`00${dialDigits}`)) {
    national = cleaned.slice(2 + dialDigits.length);
  } else if (cleaned.startsWith('00')) {
    return null;
  } else if (
    cleaned.startsWith(dialDigits) &&
    cleaned.length > country.maxDigits
  ) {
    national = cleaned.slice(dialDigits.length);
  } else if (
    cleaned.startsWith('0') &&
    cleaned.length >= country.minDigits + 1 &&
    cleaned.length <= country.maxDigits + 1
  ) {
    national = cleaned.slice(1);
  } else {
    national = cleaned;
  }

  if (
    national.length < country.minDigits ||
    national.length > country.maxDigits ||
    national.startsWith('0')
  ) {
    return null;
  }

  const totalE164Digits = dialDigits.length + national.length;
  if (totalE164Digits < 8 || totalE164Digits > 15) {
    return null;
  }

  return `${country.dialCode}${national}`;
}

/**
 * Backward-compatible Nigerian phone helpers.
 */
export function extractNigerianNationalDigits(raw: string): string {
  return extractNationalDigits(raw, DEFAULT_COUNTRY);
}

export function formatNigerianNationalPhone(raw: string): string {
  return formatNationalPhone(raw, DEFAULT_COUNTRY);
}

export function toE164Nigeria(raw: string): string | null {
  return toE164(raw, DEFAULT_COUNTRY);
}

/**
 * Formats an E.164 number such as "+2348012345678" or "+447700900123" for display.
 */
export function formatE164ForDisplay(e164: string): string {
  const matched = COUNTRIES_BY_DIAL_CODE_LENGTH.find((country) =>
    e164.startsWith(country.dialCode),
  );
  if (!matched) {
    return e164;
  }
  const national = e164.slice(matched.dialCode.length);
  if (!/^\d+$/.test(national)) {
    return e164;
  }
  return `${matched.dialCode} ${formatNationalPhone(national, matched)}`;
}
