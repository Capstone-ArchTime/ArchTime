import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageLoading from '@/components/PageLoading';
import PilotFallback from '@/components/PilotFallback';
import { loadComparePilot } from '@/hybrid/load';
import { lookNow } from '@/hybrid/look';
import { backToDrawing } from '@/features/compare-link';
import { defineMessages, useMessages } from '@/i18n/define';
import Compare from '@/pages/developer-analyst/Compare';

const MSG = defineMessages({ files: 'This page compares by release, by file and in the technical C4 diagram.', back: 'What changed in the architecture' }, { files: 'Trang này so sánh theo release, theo tệp và bằng sơ đồ C4 kỹ thuật.', back: 'Xem điều gì thay đổi trong kiến trúc' });

type Page = Awaited<ReturnType<NonNullable<typeof loadComparePilot>>>;
let here: Page | undefined;

function Pilot({ projectId, onUsual }: { projectId: string; onUsual: () => void }) {
  const [page, setPage] = useState(here), [failed, setFailed] = useState<unknown>();
  useEffect(() => { if (!page) loadComparePilot!().then(p => { here = p; setPage(p); }, setFailed); }, [page]);
  // For PilotFallback: the page in use is shown instead.
  if (failed) throw failed;
  return page ? <DashboardLayout><page.default projectId={projectId} onUsual={onUsual} /></DashboardLayout> : <PageLoading />;
}

/**
 * Compare, in the look the person has the trial in. The trial answers "what changed in the architecture" (`view=c4`,
 * `view=timeline`, or no view asked for); by release, by file, and the technical C4 comparison stay with the page in use.
 */
export default function CompareView() {
  const { projectId } = useParams(), { search } = useLocation(), navigate = useNavigate(), m = useMessages(MSG), q = new URLSearchParams(search), view = q.get('view');
  const [usual, setUsual] = useState<string>();
  const onUsual = useCallback(() => setUsual(search), [search]);
  const ours = view ? view === 'c4' || view === 'timeline' : !q.get('base') && !q.get('target');
  if (!loadComparePilot || !projectId || lookNow() !== 'new') return <Compare />;
  if (usual === search) return <Compare />;
  if (!ours || q.get('look') === 'technical') {
    // About the pair chosen on that page, at the level the reader left.
    const to = (base?: string, target?: string) => backToDrawing(projectId, q, base, target);
    // Another view is another opening of that page, which reads its view once. The pair may change under it.
    return <Compare key={`${view}|${q.get('look')}|${q.get('container')}`} onC4={(base, target) => navigate(to(base, target))} top={(base, target) => <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--at-muted)]" data-usual-compare>{m('files')}<Link to={to(base, target)} className="inline-flex items-center gap-1 font-medium text-[var(--at-link)] hover:underline">{m('back')}<ArrowRight size={14} aria-hidden /></Link></p>} />;
  }
  return <PilotFallback page="comparison" instead={<Compare />}><Pilot key={projectId} projectId={projectId} onUsual={onUsual} /></PilotFallback>;
}
