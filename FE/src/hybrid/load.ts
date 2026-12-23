declare const __HYBRID_PREVIEW__: boolean | undefined;

/**
 * The preview's pages, or null in a build without them. The constant is read here, at the import itself: read through
 * another module (flag.ts) the bundler keeps the import, and the pages and pictures would ship with every build.
 */
export const loadHybrid = typeof __HYBRID_PREVIEW__ !== 'undefined' && __HYBRID_PREVIEW__ ? () => import('./HybridPage') : null;

/** The "Start here" pilot of the workspace page, or null in a build without it (VITE_HYBRID_START unset or "off"). */
declare const __HYBRID_START__: boolean | undefined;
declare const __HYBRID_START_DEFAULT__: boolean | undefined;
export const loadStartPilot = typeof __HYBRID_START__ !== 'undefined' && __HYBRID_START__ ? () => import('./pilot/StartPilot') : null;
/** The same trial, on the page its main button leads to. */
export const loadJourneyPilot = typeof __HYBRID_START__ !== 'undefined' && __HYBRID_START__ ? () => import('./pilot/JourneyPilot') : null;
/** The journey's file once it is here, so a page that fetched it ahead shows it at once (React.lazy always shows its fallback first). */
let journey: Awaited<ReturnType<NonNullable<typeof loadJourneyPilot>>> | undefined;
export const journeyHere = () => journey;
export const fetchJourney = async () => (journey ??= await loadJourneyPilot!());
/** The same trial, on the applications and what is inside them; its file is kept once it is here, as the journey's is. */
export const loadMapPilot = typeof __HYBRID_START__ !== 'undefined' && __HYBRID_START__ ? () => import('./pilot/MapPilot') : null;
let map: Awaited<ReturnType<NonNullable<typeof loadMapPilot>>> | undefined;
export const mapHere = () => map;
export const fetchMap = async () => (map ??= await loadMapPilot!());
/** The same trial, on the screens of an application and on what to start a journey from. */
export const loadScreensPilot = typeof __HYBRID_START__ !== 'undefined' && __HYBRID_START__ ? () => import('./pilot/ScreensPilot') : null;
let screens: Awaited<ReturnType<NonNullable<typeof loadScreensPilot>>> | undefined;
export const screensHere = () => screens;
export const fetchScreens = async () => (screens ??= await loadScreensPilot!());
/** The same trial, on every other page: its colours, corners and letters. */
export const loadSkin = typeof __HYBRID_START__ !== 'undefined' && __HYBRID_START__ ? () => import('./skin') : null;
/** The same trial, on the comparison of two moments. */
export const loadComparePilot = typeof __HYBRID_START__ !== 'undefined' && __HYBRID_START__ ? () => import('./pilot/ComparePilot') : null;
/** Shown without being asked for (VITE_HYBRID_START=on); else each person opens it with a button. */
export const START_PILOT_DEFAULT: boolean = typeof __HYBRID_START_DEFAULT__ !== 'undefined' && __HYBRID_START_DEFAULT__;
