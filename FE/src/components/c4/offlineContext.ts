import { createContext } from 'react';
import type { Capture } from '@/features/c4/offline';

export const OfflineContext = createContext<((item:Capture)=>void)|null>(null);
