/**
 * Display formatting. Dates show in the viewer's own time zone and locale (the admin
 * user's browser); money in the store currency (PHP for Hundredfold).
 */
const locale = navigator.language || 'en-US';

const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const peso = new Intl.NumberFormat(locale, {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0,
});
const dateTime = new Intl.DateTimeFormat(locale, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const dateOnly = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
const dateYear = new Intl.DateTimeFormat(locale, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

export const formatNumber = (n: number) => integer.format(n);
export const formatMoney = (n: number) => peso.format(n);
export const formatPercent = (ratio: number) => `${Math.round(ratio * 100)}%`;

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

export function formatDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return (date.getFullYear() === now.getFullYear() ? dateOnly : dateYear).format(date);
}

/** "Dec 20 – Dec 27" */
export function formatRange(fromIso: string, toIso: string): string {
  return `${formatDate(fromIso)} – ${formatDate(toIso)}`;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/** "in 3 days", "5 hours ago", "now". */
export function formatRelative(iso: string, now = Date.now()): string {
  const diff = new Date(iso).getTime() - now;
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return relative.format(Math.round(diff / ms), unit);
  }
  return relative.format(0, 'minute');
}

/** Units per hour as something a merchant can picture: "4.2/day" or "1.3/h". */
export function formatVelocity(perHour: number): string {
  if (perHour <= 0) return 'No recent sales';
  return perHour < 1 ? `${(perHour * 24).toFixed(1)}/day` : `${perHour.toFixed(1)}/h`;
}

/** "Vanguard Guild Hoodie / M"; single-variant products show just the product title. */
export function variantName(variant: { title: string; product: { title: string } }): string {
  return variant.title === 'Default Title'
    ? variant.product.title
    : `${variant.product.title} / ${variant.title}`;
}
