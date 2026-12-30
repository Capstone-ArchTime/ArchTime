import { useLocation } from 'react-router-dom';
import { readBack } from './back-link';
import type { BackLink } from './back-link';

/** The `state` for a link to a further page, so the way back this page was opened with (a learning step, say) is still offered there. */
export function useKeepBack(): { back: BackLink } | undefined {
  const back = readBack(useLocation().state);
  return back ? { back } : undefined;
}
