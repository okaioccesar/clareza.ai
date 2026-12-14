/**
 * Product name in one place. The build replaces %BRAND%, %TAGLINE% and %CONTACT% in the
 * HTML pages, so renaming the product only requires changing this file (and the logo in public/).
 */
export const brand = {
  name: 'Elio',
  /** Used in exported file names. */
  slug: 'elio',
  tagline: 'Você fala. Ele organiza. Um degrau por dia.',
  /** Public support / privacy contact shown in the privacy policy. Empty until defined. */
  contactEmail: 'stepuporg.sac@gmail.com',
  /** Date the privacy policy was last updated (shown on the page). */
  privacyUpdated: '10 de dezembro de 2026',
} as const;
