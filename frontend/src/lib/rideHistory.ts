import type { PaymentMethod, RideDto, RideType } from './types';

export interface RideMonthSection {
  title: string;
  data: RideDto[];
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function formatMonthHeading(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return 'Earlier';
  }
  return `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatRideDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const day = date.getDate();
  const month = SHORT_MONTH_NAMES[date.getMonth()];
  const rawHours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const period = rawHours >= 12 ? 'PM' : 'AM';
  const hours12 = rawHours % 12 || 12;
  return `${month} ${day}, ${hours12}:${minutes} ${period}`;
}

/**
 * Groups history rides into sections ordered by first appearance (preserving newest-first API order).
 */
export function groupRidesByMonth(rides: RideDto[]): RideMonthSection[] {
  const sections: RideMonthSection[] = [];
  const sectionMap = new Map<string, RideMonthSection>();

  for (const ride of rides) {
    const title = formatMonthHeading(ride.created_at);
    let section = sectionMap.get(title);
    if (!section) {
      section = { title, data: [] };
      sectionMap.set(title, section);
      sections.push(section);
    }
    section.data.push(ride);
  }

  return sections;
}

export function getRideTypeLabel(rideType: RideType): string {
  switch (rideType) {
    case 'gogo_luxury':
      return 'GoGo Luxury';
    case 'gogo_share':
      return 'GoGo Share';
    case 'gogo_basic':
    default:
      return 'GoGo Basic';
  }
}

export function getPaymentMethodLabel(method: PaymentMethod | string): string {
  switch (method) {
    case 'cash':
      return 'Cash';
    case 'bank_transfer':
      return 'Bank Transfer';
    case 'ussd':
      return 'USSD';
    case 'card':
      return 'Credit/Debit Card';
    default:
      return method;
  }
}
