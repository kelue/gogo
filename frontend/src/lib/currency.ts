function groupThousands(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats an integer amount in kobo (100 kobo = ₦1) as Nigerian Naira.
 * - 0 -> '₦0.00'
 * - Whole Naira amounts (divisible by 100) -> '₦5,000'
 * - Fractional Naira amounts -> '₦7,525.50'
 */
export function formatNaira(kobo: number): string {
  if (!Number.isFinite(kobo)) {
    return '₦0.00';
  }

  const rounded = Math.round(kobo);
  if (rounded === 0) {
    return '₦0.00';
  }

  const sign = rounded < 0 ? '-' : '';
  const absKobo = Math.abs(rounded);
  const naira = Math.floor(absKobo / 100);
  const remainderKobo = absKobo % 100;
  const formattedWhole = groupThousands(String(naira));

  if (remainderKobo === 0) {
    return `${sign}₦${formattedWhole}`;
  }

  const formattedFraction = String(remainderKobo).padStart(2, '0');
  return `${sign}₦${formattedWhole}.${formattedFraction}`;
}
