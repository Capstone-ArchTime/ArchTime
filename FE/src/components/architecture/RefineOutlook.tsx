import { Link } from 'react-router-dom';
import type { Outlook } from '@/features/architecture/refine-mode';
import { OUTLOOK, outlookText } from '@/features/architecture/refine-words';
import { useMessages } from '@/i18n/define';
import { formatDateTime } from '@/i18n/format';

/** Under the refine button: what the AI may do here and why, or that there is no credit and what works without it. */
export default function RefineOutlook({ outlook }: { outlook: Outlook }) {
  const m = useMessages(OUTLOOK);
  const { credit, blocked, unavailable } = outlook, text = outlookText(outlook);
  // A workspace runs on its owner's credit. The server tells how much is left only to those who may see that plan.
  const others = credit?.owner === 'personal' && credit.remainingPercent === undefined;
  if (unavailable) return <p role="status" className="text-[var(--at-text)]">{m('unavailable')} {m('still')}</p>;
  if (blocked && credit) return <p role="status" className="text-[var(--at-text)]">
    {m(others ? 'owner' : credit.owner)} {credit.resetsAt && m('resets', { date: formatDateTime(credit.resetsAt) })} {m('still')} {(credit.owner === 'personal' ? !others : credit.organizationId) && <Link to={credit.organizationId ? `/billing?organizationId=${encodeURIComponent(credit.organizationId)}` : '/billing'} className="text-[var(--at-link)] underline">{m('plans')}</Link>}
  </p>;
  const low = credit?.enforced && credit.remainingPercent !== undefined && credit.remainingPercent <= 10 ? m('low', { n: Math.round(credit.remainingPercent) }) : '';
  return text || low ? <p className="text-[var(--at-muted)]">{text} {low}</p> : null;
}
