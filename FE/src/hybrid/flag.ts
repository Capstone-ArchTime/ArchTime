/** Set by vite.config.ts: true on the dev server or in a build made with VITE_HYBRID_PREVIEW=true, else false. */
declare const __HYBRID_PREVIEW__: boolean | undefined;

/** Whether the Hybrid Edition preview is part of this build. The app's own pages never link to it. */
export const HYBRID_PREVIEW: boolean = typeof __HYBRID_PREVIEW__ !== 'undefined' && __HYBRID_PREVIEW__;
