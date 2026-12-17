/**
 * Required scopes that a grant doesn't cover. Shopify drops `read_x` from the granted list
 * when `write_x` is granted, because write access includes reading.
 */
export function missingScopes(required: readonly string[], granted: string): string[] {
  const have = new Set(granted.split(',').map((s) => s.trim()));
  return required.filter((s) => !have.has(s) && !have.has(s.replace(/^read_/, 'write_')));
}
