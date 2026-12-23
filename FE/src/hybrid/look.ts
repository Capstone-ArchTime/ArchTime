import { readStartLook, resolveStartLook, type StartLook } from '../features/start-look';
import { loadJourneyPilot, START_PILOT_DEFAULT } from './load';

/** The look Feature Journey opens in: what the build has, and what this person chose on Start here. */
export const lookNow = (): StartLook => resolveStartLook({ built: !!loadJourneyPilot, byDefault: START_PILOT_DEFAULT, saved: readStartLook() });
