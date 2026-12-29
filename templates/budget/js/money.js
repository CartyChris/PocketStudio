// Amounts are kept as whole cents, so adding them up never goes wrong by a fraction.

/** Reads what people and banks write: 12.50, 12,50, 1,234.56, 1.234,56, 1 234,56, -5, (5.00), $5, 5 EUR. Null when it is not an amount. */
export function parseAmount(text) {
  let s = String(text ?? '').trim();
  const minus = /^\(.*\)$/.test(s) || /[-\u2212]/.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(','), last = Math.max(dot, comma);
  let whole = s, part = '';
  if (last >= 0) {
    const sign = s[last], after = s.length - last - 1, both = dot >= 0 && comma >= 0, many = s.split(sign).length > 2;
    // The last sign is the decimal one, unless it can only separate thousands: 1,234 or 1.234.567.
    if (both || (!many && after !== 3)) { whole = s.slice(0, last); part = s.slice(last + 1); }
  }
  whole = whole.replace(/[.,]/g, '');
  const cents = Math.round(Number((whole || '0') + '.' + (part.replace(/\D/g, '') || '0')) * 100);
  return Number.isSafeInteger(cents) ? (minus ? -cents : cents) : null;
}
export const format = (cents, currency, digits) => new Intl.NumberFormat(undefined, { style: 'currency', currency, ...(digits === undefined ? {} : { maximumFractionDigits: digits, minimumFractionDigits: digits }) }).format(cents / 100);
/** 1234 -> "12.34", for files and for the amount box. */
export const plain = (cents) => (cents < 0 ? '-' : '') + Math.floor(Math.abs(cents) / 100) + '.' + String(Math.abs(cents) % 100).padStart(2, '0');
