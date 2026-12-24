// The public information pages: what is agreed to (Terms), what happens to data (Privacy), common questions (FAQ) and
// where to get help (Support). They open signed in or not, from the landing page, sign-in and the account menu.
export const INFO_PAGES = [
  { path: '/terms', label: 'info.terms', page: 'Terms' },
  { path: '/privacy', label: 'info.privacy', page: 'Privacy' },
  { path: '/faq', label: 'info.faq', page: 'Faq' },
  { path: '/support', label: 'info.support', page: 'Support' },
] as const;

/**
 * The day the Terms and the Privacy policy last changed, shown at their top in the page language. Local noon, so the day
 * is the same in every time zone (a bare date would be read as UTC midnight, the day before west of Greenwich).
 */
export const LEGAL_UPDATED = '2026-12-24T12:00:00';

/**
 * The address people write to for help, set at build time (VITE_SUPPORT_EMAIL); undefined when none is set, and then the
 * Support page sends them to their project manager or administrator only. Only an address with one "@" is used.
 */
export function supportEmail(value: unknown = import.meta.env?.VITE_SUPPORT_EMAIL): string | undefined {
  const email = typeof value === 'string' ? value.trim() : '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}
