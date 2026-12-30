import {
  DEFAULT_COUNTRY,
  SUPPORTED_COUNTRIES,
  extractNationalDigits,
  formatE164ForDisplay,
  formatNationalPhone,
  toE164,
  toE164Nigeria,
} from '../phone';

function getCountry(iso: string) {
  const found = SUPPORTED_COUNTRIES.find((c) => c.iso === iso);
  if (!found) {
    throw new Error(`Missing test country: ${iso}`);
  }
  return found;
}

describe('phone utilities', () => {
  it('defaults to Nigeria (+234)', () => {
    expect(DEFAULT_COUNTRY.iso).toBe('NG');
    expect(DEFAULT_COUNTRY.dialCode).toBe('+234');
  });

  it('normalizes Nigerian local, pasted, and E.164 inputs', () => {
    expect(toE164('08012345678', DEFAULT_COUNTRY)).toBe('+2348012345678');
    expect(toE164('801 234 5678', DEFAULT_COUNTRY)).toBe('+2348012345678');
    expect(toE164('+234 801 234 5678', DEFAULT_COUNTRY)).toBe('+2348012345678');
    expect(toE164('002348012345678', DEFAULT_COUNTRY)).toBe('+2348012345678');
    expect(toE164('2348012345678', DEFAULT_COUNTRY)).toBe('+2348012345678');
    expect(toE164Nigeria('08113918452')).toBe('+2348113918452');
  });

  it('normalizes international countries including trunk 0 and pasted prefixes', () => {
    const gb = getCountry('GB');
    const us = getCountry('US');
    const gh = getCountry('GH');
    const de = getCountry('DE');

    expect(toE164('07700 900123', gb)).toBe('+447700900123');
    expect(toE164('+44 7700 900123', gb)).toBe('+447700900123');
    expect(toE164('00447700900123', gb)).toBe('+447700900123');

    expect(toE164('(415) 555-2671', us)).toBe('+14155552671');
    expect(toE164('+1 415 555 2671', us)).toBe('+14155552671');
    expect(toE164('14155552671', us)).toBe('+14155552671');

    expect(toE164('024 123 4567', gh)).toBe('+233241234567');
    expect(toE164('+233241234567', gh)).toBe('+233241234567');

    expect(toE164('015123456789', de)).toBe('+4915123456789');
    expect(toE164('01512345678', de)).toBe('+491512345678');
  });

  it('does not strip valid leading digits matching dialCode when length is national', () => {
    const us = getCountry('US');
    expect(extractNationalDigits('1234567890', us)).toBe('1234567890');
    expect(extractNationalDigits('+1 415 555 2671', us)).toBe('4155552671');
    expect(extractNationalDigits('14155552671', us)).toBe('4155552671');
  });

  it('rejects invalid lengths, wrong country prefixes, leading zeros after prefix, and letters', () => {
    const gb = getCountry('GB');

    expect(toE164('', DEFAULT_COUNTRY)).toBeNull();
    expect(toE164('12345', DEFAULT_COUNTRY)).toBeNull();
    expect(toE164('+447700900123', DEFAULT_COUNTRY)).toBeNull();
    expect(toE164('00447700900123', DEFAULT_COUNTRY)).toBeNull();
    expect(toE164('+23408012345678', DEFAULT_COUNTRY)).toBeNull();
    expect(toE164('801abc5678', DEFAULT_COUNTRY)).toBeNull();
    expect(toE164('770090012', gb)).toBeNull();
    expect(toE164('77009001234', gb)).toBeNull();
  });

  it('formats national input and E.164 display strings cleanly', () => {
    const de = getCountry('DE');

    expect(formatNationalPhone('08113918452', DEFAULT_COUNTRY)).toBe('811 391 8452');
    expect(formatNationalPhone('015123456789', de)).toBe('151 2345 6789');

    expect(formatE164ForDisplay('+2348012345678')).toBe('+234 801 234 5678');
    expect(formatE164ForDisplay('+447700900123')).toBe('+44 770 090 0123');
    expect(formatE164ForDisplay('+14155552671')).toBe('+1 415 555 2671');
    expect(formatE164ForDisplay('+353851234567')).toBe('+353 851 234 567');
    expect(formatE164ForDisplay('+9991234567')).toBe('+9991234567');
  });
});
