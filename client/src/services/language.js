export const bcp47Pattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function normalizeDisplayLanguage(value) {
  const trimmed = String(value || '').trim();
  return bcp47Pattern.test(trimmed) ? trimmed : '';
}
