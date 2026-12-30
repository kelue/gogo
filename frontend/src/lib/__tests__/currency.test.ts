import { formatNaira } from '../currency';

describe('formatNaira', () => {
  it('formats zero kobo as ₦0.00', () => {
    expect(formatNaira(0)).toBe('₦0.00');
  });

  it('formats whole-naira amounts without trailing decimals and with thousands separators', () => {
    expect(formatNaira(500000)).toBe('₦5,000');
    expect(formatNaira(1500000)).toBe('₦15,000');
    expect(formatNaira(205400)).toBe('₦2,054');
    expect(formatNaira(100)).toBe('₦1');
  });

  it('formats fractional-naira amounts with two decimal places', () => {
    expect(formatNaira(752550)).toBe('₦7,525.50');
    expect(formatNaira(50)).toBe('₦0.50');
    expect(formatNaira(105)).toBe('₦1.05');
  });

  it('handles negative kobo values cleanly', () => {
    expect(formatNaira(-250000)).toBe('-₦2,500');
    expect(formatNaira(-12550)).toBe('-₦125.50');
  });
});
