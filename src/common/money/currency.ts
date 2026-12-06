/**
 * ISO 4217 currency precision registry and helpers.
 *
 * Never assume every currency has 2 decimal places:
 * - 0 decimals: BIF, CLP, DJF, GNF, ISK, JPY, KMF, KRW, PYG, RWF, UGX, VND, VUV, XAF, XOF, XPF
 * - 3 decimals: BHD, IQD, JOD, KWD, LYD, OMR, TND
 * - 2 decimals: all other standard ISO 4217 currencies (INR, USD, EUR, GBP, etc.)
 */

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

const THREE_DECIMAL_CURRENCIES = new Set([
  'BHD',
  'IQD',
  'JOD',
  'KWD',
  'LYD',
  'OMR',
  'TND',
]);

const CURRENCY_CODE_REGEX = /^[A-Z]{3}$/;

export function normalizeCurrencyCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidCurrencyCode(raw: string): boolean {
  return CURRENCY_CODE_REGEX.test(normalizeCurrencyCode(raw));
}

export function getCurrencyMinorDigits(currency: string): 0 | 2 | 3 {
  const code = normalizeCurrencyCode(currency);
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

export function formatMinorToMajorString(
  minor: bigint,
  currency: string,
): string {
  const digits = getCurrencyMinorDigits(currency);
  if (digits === 0) {
    return minor.toString();
  }
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const divisor = 10n ** BigInt(digits);
  const whole = abs / divisor;
  const frac = (abs % divisor).toString().padStart(digits, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}
