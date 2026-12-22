// The repository a workspace reads, for the checked notes (journey-notes) that hold only there. The workspace page
// provides it; with none, no note is used.
import { createContext, useContext, useMemo } from 'react';
import { notesIn, type JourneyNote } from '@/features/c4/journey-notes';

const Repository = createContext<string | undefined>(undefined);

export const JourneyRepository = Repository.Provider;
export const useJourneyRepository = () => useContext(Repository);

/** The notes that hold for this workspace's repository at this commit (none while either is unknown). */
export function useJourneyNotes(commit: string | undefined): JourneyNote[] {
  const repository = useContext(Repository);
  return useMemo(() => notesIn({ repository, commit }), [repository, commit]);
}
