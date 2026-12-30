import { useSyncExternalStore } from 'react';
import { readerStore } from '@/features/reader-store';

/** The document open now, if any. */
export const useReaderRequest = () => useSyncExternalStore(readerStore.subscribe, readerStore.get);
