/**
 * Expands a raw phone number into common normalized variants (digits-only,
 * with/without leading '+', 10-digit local, +91/91/0 prefixes) so matching
 * works across formatting differences.
 */
export function expandPhoneVariants(raw: string): string[] {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  const variants = new Set<string>();
  if (trimmed) variants.add(trimmed);
  if (digits) {
    variants.add(digits);
    variants.add(`+${digits}`);
    if (digits.length >= 10) {
      const last10 = digits.slice(-10);
      variants.add(last10);
      variants.add(`+91${last10}`);
      variants.add(`91${last10}`);
      variants.add(`0${last10}`);
    }
  }
  return Array.from(variants);
}

/**
 * Checks whether two raw phone numbers represent the same number under
 * normalized variant expansion.
 */
export function phonesMatch(a?: string | null, b?: string | null): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  const setA = new Set(expandPhoneVariants(a));
  return expandPhoneVariants(b).some((v) => setA.has(v));
}
