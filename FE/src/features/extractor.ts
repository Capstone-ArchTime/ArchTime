/**
 * The extractor version that read a snapshot, as the pages compare it. "no-package-links" is the same version as
 * "package-links": it looked for TypeScript imports through aliases and workspace packages and found none.
 */
export const readBy = (extractor = 'v1') => extractor.replace(/^no-(?=package-links$)/, '');
