import { useEffect, useState } from 'react';
import { projectHref } from '@/features/project-routes';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, Tag } from 'antd';
import { ArrowRight, BookOpen, Boxes, Footprints, GitCommitHorizontal, GraduationCap, Map as MapIcon, MessageCircleQuestionMark, Pickaxe, Target, Users } from 'lucide-react';
import WhereToStart from './WhereToStart';
import FeatureEntries, { type FlowLink } from './FeatureEntries';
import { useFeatureCatalog } from '@/components/c4/useFeatureCatalog';
import { featureLink } from '@/components/c4/journey-words';
import { sectionFeature } from '@/features/c4/journey-notes';
import { useJourneyNotes } from '@/components/c4/journey-scope';
import { getAssignableMembers, getMyPaths, getWorkspaceRefs } from '@/features/onboarding-api';
import type { MyPath, ProjectMember, WorkspaceDecision } from '@/features/onboarding-api';
import { learningHref, mentorHref } from '@/features/onboarding-context';
import { progressText } from '@/features/onboarding-view';
import { keyDecisions, pathOfWorkspace, peopleToAsk } from '@/features/workspace-start';
import { shownStyles } from '@/features/architecture/overview';
import type { ArchitectureOverview } from '@/features/architecture/overview';
import type { Evolution } from '@/features/architecture/evolution';
import { EVOLUTION_MARK } from '@/features/architecture/evolution';
import { projectRoleLabel } from '@/features/role-labels';
import { ARCH_MSG } from '@/components/architecture/architecture-messages';
import { defineMessages, useMessages } from '@/i18n/define';
import { useAskAi } from '@/features/ask-ai-context';

const MSG = defineMessages({
  title: 'Start here', intro: 'Everything a newcomer needs to find their way in {name}, from what is already recorded. Nothing here is written by an AI.',
  youAre: 'Your role here: {role}.', ask: 'Ask', askTip: 'People who look after this workspace',
  path: 'Your learning path', continue: 'Continue', review: 'Review', noPath: 'No learning path has been given to you here yet. The reading order below is a good place to start meanwhile.', noPathYet: 'No learning path has been given to you here yet.', or: ' or ',
  s1: 'What the system looks like', s1Style: 'It reads as {style} ({level}).', s1NoStyle: 'No familiar architecture style was recognised: the drawings show its main parts and how they depend on each other.',
  s1Body: 'Start from the big picture (the applications, data stores and external systems), then open the components.',
  containers: 'Big picture (C2)', map: 'Component map', challenge: 'Test yourself', challengeTip: 'Three short questions answered by clicking the component diagram: who owns a route, who breaks if a part changes, which parts use each other.',
  s2Why: 'How ArchTime works this order out', s2WhyHelp: 'Follow, step by step, the code that computes this order, with the lines that show it',
  s2: 'Read it in this order', s2Body: 'A component comes after the ones it uses, so each one makes sense when you reach it.',
  s3: 'Decisions to know', s3Body: 'Accepted design decisions, newest first.', s3None: 'No accepted design decision is recorded for this workspace yet.',
  s4: 'What changed lately', s4Body: 'Since the previous snapshot, on the map.', s4None: 'No component was added, split, merged, renamed or removed since the previous snapshot.', s4Unknown: 'The changes between snapshots are not available here yet: Compare versions shows them.',
  allChanges: 'All changes', compare: 'Compare versions',
  askAi: 'Ask the AI to explain this architecture', askAiBody: 'The answer only uses what was mined for this workspace and cites it.',
  question: 'Explain the architecture of {name} to someone new to the project: its main parts, how they depend on each other, and what to read first.',
  unmined: 'Not mined yet', unminedBody: 'The repository of {name} has not been read yet, so there is no map, reading order or history to show. Once it is mined, this page fills in.',
  unminedAsk: 'Ask {names} to mine it. Meanwhile, your learning path and the people to ask are where to start.', unminedAskAnyone: 'A project manager of this workspace can mine it. Meanwhile, your learning path is where to start.',
  mine: 'Collect data',
  sFlow: 'Follow a feature, step by step', sFlowBody: 'Walk the calls a feature makes, from where it starts to its data, with the evidence of each step.',
}, {
  title: 'Bắt đầu', intro: 'Những gì người mới cần để định hướng trong {name}, lấy từ dữ liệu đã ghi nhận. Không phần nào ở đây do AI viết.',
  youAre: 'Vai trò của bạn ở đây: {role}.', ask: 'Hỏi', askTip: 'Những người phụ trách không gian làm việc này',
  path: 'Lộ trình học của bạn', continue: 'Học tiếp', review: 'Xem lại', noPath: 'Bạn chưa được giao lộ trình học nào ở đây. Trong lúc chờ, thứ tự đọc bên dưới là chỗ tốt để bắt đầu.', noPathYet: 'Bạn chưa được giao lộ trình học nào ở đây.', or: ' hoặc ',
  s1: 'Hệ thống trông thế nào', s1Style: 'Hệ thống có dạng {style} ({level}).', s1NoStyle: 'Chưa nhận ra kiểu kiến trúc quen thuộc nào: các sơ đồ cho thấy những phần chính và cách chúng phụ thuộc nhau.',
  s1Body: 'Bắt đầu từ bức tranh tổng thể (các ứng dụng, kho dữ liệu và hệ thống ngoài), rồi mở các thành phần.',
  containers: 'Tổng quan (C2)', map: 'Bản đồ thành phần', challenge: 'Tự kiểm tra', challengeTip: 'Ba câu hỏi ngắn, trả lời bằng cách bấm lên sơ đồ thành phần: route nào thuộc phần nào, sửa một phần thì phần nào hỏng theo, phần nào dùng lẫn nhau.',
  s2Why: 'ArchTime tính thứ tự này thế nào', s2WhyHelp: 'Đi theo từng bước phần mã tính ra thứ tự này, kèm các dòng mã chứng minh',
  s2: 'Đọc theo thứ tự này', s2Body: 'Một thành phần đứng sau những thành phần nó dùng, nên khi tới lượt bạn sẽ hiểu được nó.',
  s3: 'Các quyết định cần biết', s3Body: 'Các quyết định thiết kế đã được chấp nhận, mới nhất trước.', s3None: 'Không gian làm việc này chưa có quyết định thiết kế nào được chấp nhận.',
  s4: 'Thay đổi gần đây', s4Body: 'So với phiên bản trước, trên bản đồ.', s4None: 'Không có thành phần nào được thêm, tách, gộp, đổi tên hay xoá so với phiên bản trước.', s4Unknown: 'Chưa xem được thay đổi giữa các phiên bản ở đây: mục So sánh phiên bản cho thấy chúng.',
  allChanges: 'Mọi thay đổi', compare: 'So sánh phiên bản',
  askAi: 'Nhờ AI giải thích kiến trúc này', askAiBody: 'Câu trả lời chỉ dùng dữ liệu đã mine của không gian làm việc này và có trích dẫn.',
  question: 'Hãy giải thích kiến trúc của {name} cho người mới vào dự án: các phần chính, chúng phụ thuộc nhau thế nào, và nên đọc phần nào trước.',
  unmined: 'Chưa được mine', unminedBody: 'Repository của {name} chưa được đọc, nên chưa có bản đồ, thứ tự đọc hay lịch sử để hiển thị. Khi được mine, trang này sẽ có đủ.',
  unminedAsk: 'Hãy nhờ {names} mine repository. Trong lúc chờ, lộ trình học và những người có thể hỏi là chỗ để bắt đầu.', unminedAskAnyone: 'Quản lý dự án của không gian làm việc này có thể mine repository. Trong lúc chờ, lộ trình học là chỗ để bắt đầu.',
  mine: 'Thu thập dữ liệu',
  sFlow: 'Đi theo một chức năng, từng bước', sFlowBody: 'Đi qua các lời gọi của một chức năng, từ nơi nó bắt đầu tới dữ liệu, kèm bằng chứng của từng bước.',
});

const askClass = 'flex h-10 shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--at-line)] px-5 text-sm text-[var(--at-link)] hover:bg-[var(--at-panel-2)]';
const card = 'rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] p-5 sm:p-6';
const CHANGES_SHOWN = 4;

function Section({ n, icon: Icon, title, body, children, aside }: { n: number; icon: typeof Boxes; title: string; body?: string; children: ReactNode; aside?: ReactNode }) {
  return <section aria-labelledby={`start-s${n}`} className={card}>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--at-panel-2)] text-[var(--at-link)]"><Icon size={15} aria-hidden="true" /></span>
        <div className="min-w-0">
          <h3 id={`start-s${n}`} className="text-base font-semibold text-[var(--at-text)]"><span className="mr-1.5 text-[var(--at-muted)]">{n}.</span>{title}</h3>
          {body && <p className="mt-0.5 text-sm text-[var(--at-muted)]">{body}</p>}
        </div>
      </div>
      {aside}
    </div>
    {children}
  </section>;
}

function Decisions({ decisions }: { decisions: WorkspaceDecision[] }) {
  return <ul className="space-y-3">{decisions.map(d => <li key={d.id} className="text-sm">
    <p className="font-medium text-[var(--at-text)] break-words"><span className="mr-1 font-mono text-xs text-[var(--at-muted)]">ADR-{d.number}</span>{d.title}</p>
    {d.decision.trim() && <p className="mt-0.5 line-clamp-2 text-xs text-[var(--at-muted)]">{d.decision}</p>}
  </li>)}</ul>;
}

/**
 * The "Start here" tab of a workspace: who you are in it and who to ask, your learning path, the big picture, the reading
 * order and where the code changes often, the decisions to know and what changed lately, and a question for the AI.
 * Each part loads on its own; one that cannot be read is left out rather than blocking the rest.
 */
export default function WorkspaceStart({ projectId, projectName, role, mined, onMine, overview, evolution, onContainers, onMap, onComponent, onFlow, onChallenge, names }: {
  projectId: string;
  /** The names the map shows for its components, so the reading order says the same. */
  names?: ReadonlyMap<string, string>;
  projectName: string;
  /** The account's role in the workspace; null until known. */
  role: string | null;
  /** Whether the workspace has a mined snapshot; null while unknown. Unmined, one card stands for the parts that need one. */
  mined: boolean | null;
  /** Opens mining, for someone who may mine the workspace. */
  onMine?: () => void;
  overview: ArchitectureOverview | null;
  evolution: Evolution | null;
  onContainers: () => void;
  onMap: () => void;
  onComponent: (componentId: string) => void;
  /** Opens Feature Flow, on a journey when the link names one. */
  onFlow?: (link: FlowLink) => void;
  /** Opens the component diagram with its light challenges. */
  onChallenge?: () => void;
}) {
  const m = useMessages(MSG);
  const a = useMessages(ARCH_MSG);
  const askAi = useAskAi();
  const [people, setPeople] = useState<ProjectMember[] | null>(null);
  const [path, setPath] = useState<MyPath | null | undefined>(undefined);
  const [decisions, setDecisions] = useState<WorkspaceDecision[] | null>(null);
  const [allChanges, setAllChanges] = useState(false);
  // Feature Journey: the features to start from, and the journey of the section below when a checked note links one.
  const catalog = useFeatureCatalog(projectId, { enabled: !!onFlow && mined !== false });
  const notes = useJourneyNotes(catalog.status === 'ready' ? catalog.hash : undefined);
  const why = catalog.status === 'ready' ? sectionFeature(catalog.features, 'reading-order', notes) : undefined;

  useEffect(() => {
    const controller = new AbortController();
    getAssignableMembers(projectId, controller.signal).then(list => setPeople(peopleToAsk(list))).catch(() => setPeople([]));
    getMyPaths(controller.signal).then(paths => setPath(pathOfWorkspace(paths, projectId))).catch(() => setPath(null));
    getWorkspaceRefs(projectId, controller.signal).then(refs => setDecisions(keyDecisions(refs.decisions))).catch(() => setDecisions(null));
    return () => controller.abort();
  }, [projectId]);

  const scope = overview?.identification.scopes[0];
  const style = scope ? shownStyles(scope).confirmed[0] : undefined;
  const changes = evolution?.items ?? [];
  const shownChanges = allChanges ? changes : changes.slice(0, CHANGES_SHOWN);
  const name = projectName;

  return <div className="h-full overflow-y-auto">
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 xl:p-8">
      <header className="space-y-3">
        <h2 className="text-2xl font-bold tracking-tight text-[var(--at-text)]">{m('title')}</h2>
        <p className="max-w-3xl text-sm text-[var(--at-muted)]">{m('intro', { name })}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {role && <span className="text-[var(--at-text)]">{m('youAre', { role: projectRoleLabel(role) })}</span>}
          {!!people?.length && <span className="flex flex-wrap items-center gap-1.5" title={m('askTip')}>
            <Users size={14} className="text-[var(--at-link)]" aria-hidden="true" /><span className="text-[var(--at-muted)]">{m('ask')}:</span>
            {people.slice(0, 4).map(p => <Tag key={p.userId} className="!m-0" title={p.email}>{p.name} · {projectRoleLabel(p.role)}</Tag>)}
          </span>}
        </div>
      </header>

      {path !== undefined && <section aria-labelledby="start-path" className={`${card} flex flex-col gap-4 md:flex-row md:items-center`}>
        <GraduationCap size={26} className="shrink-0 text-[var(--at-link)]" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <h3 id="start-path" className="at-label uppercase text-[var(--at-muted)]">{m('path')}</h3>
          {path ? <>
            <p className="truncate font-semibold text-[var(--at-text)]">{path.title}</p>
            <div className="flex items-center gap-3">
              <div className="h-1.5 max-w-xs flex-1 bg-[var(--at-line)]" role="progressbar" aria-label={m('path')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={path.percent}>
                <div className="h-full bg-[var(--at-accent)]" style={{ width: `${path.percent}%` }} />
              </div>
              <span className="text-xs text-[var(--at-muted)]">{progressText(path)}</span>
            </div>
            {path.nextStep && <p className="truncate text-sm text-[var(--at-muted)]">{path.nextStep.index + 1}. {path.nextStep.title}</p>}
          </> : <p className="text-sm text-[var(--at-muted)]">{m(mined === false ? 'noPathYet' : 'noPath')}</p>}
        </div>
        {path && <Link to={learningHref(projectId, path.pathId, path.nextStep?.id)} className="flex h-10 shrink-0 items-center justify-center gap-2 bg-[var(--at-fill)] px-5 text-xs font-bold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]">
          {path.nextStep ? m('continue') : m('review')} <ArrowRight size={14} aria-hidden="true" />
        </Link>}
      </section>}

      {mined === false ? <>
        <section aria-labelledby="start-unmined" className={`${card} flex flex-col gap-4 sm:flex-row sm:items-center`}>
          <Pickaxe size={24} className="shrink-0 text-[var(--at-link)]" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <h3 id="start-unmined" className="font-semibold text-[var(--at-text)]">{m('unmined')}</h3>
            <p className="text-sm text-[var(--at-muted)]">{m('unminedBody', { name })}</p>
            {!onMine && <p className="text-sm text-[var(--at-muted)]">{people?.length ? m('unminedAsk', { names: people.slice(0, 2).map(p => p.name).join(m('or')) }) : m('unminedAskAnyone')}</p>}
          </div>
          {onMine && <Button type="primary" icon={<Pickaxe size={14} aria-hidden="true" />} onClick={onMine}>{m('mine')}</Button>}
        </section>
        {/* Decisions are written by hand, so they can exist before any mining; an empty section would only add noise. */}
        {!!decisions?.length && <Section n={1} icon={BookOpen} title={m('s3')} body={m('s3Body')}><Decisions decisions={decisions} /></Section>}
      </> : <>
      <Section n={1} icon={Boxes} title={m('s1')} body={m('s1Body')}>
        {/* Nothing is said about the style until the overview has been read: "none recognised" is a finding, not a wait. */}
        {scope && <p className="mb-4 text-sm text-[var(--at-text)]">{style
          ? m('s1Style', { style: a(`s_${style.style}` as Parameters<typeof a>[0]), level: a(`level_${style.level}` as Parameters<typeof a>[0]).toLowerCase() })
          : m('s1NoStyle')}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="primary" icon={<Boxes size={14} aria-hidden="true" />} onClick={onContainers}>{m('containers')}</Button>
          <Button icon={<MapIcon size={14} aria-hidden="true" />} onClick={onMap}>{m('map')}</Button>
          {onChallenge && <Button type="text" icon={<Target size={14} aria-hidden="true" />} title={m('challengeTip')} onClick={onChallenge}>{m('challenge')}</Button>}
        </div>
      </Section>

      {onFlow && <Section n={2} icon={Footprints} title={m('sFlow')} body={m('sFlowBody')}>
        <FeatureEntries catalog={catalog} onFlow={onFlow} />
      </Section>}

      <Section n={onFlow ? 3 : 2} icon={BookOpen} title={m('s2')} body={m('s2Body')}
        aside={why && onFlow && <Button icon={<Footprints size={14} aria-hidden="true" />} title={m('s2WhyHelp')} onClick={() => onFlow(featureLink(why))}>{m('s2Why')}</Button>}>
        <WhereToStart projectId={projectId} onOpen={onComponent} names={names} />
      </Section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section n={onFlow ? 4 : 3} icon={BookOpen} title={m('s3')} body={m('s3Body')}>
          {!decisions?.length
            ? <p className="text-sm text-[var(--at-muted)]">{m('s3None')}</p>
            : <Decisions decisions={decisions} />}
        </Section>

        <Section n={onFlow ? 5 : 4} icon={GitCommitHorizontal} title={m('s4')} body={m('s4Body')}
          aside={<Link to={projectHref(projectId, '/compare')} className="text-sm text-[var(--at-link)] hover:underline">{m('compare')}</Link>}>
          {changes.length === 0 ? <p className="text-sm text-[var(--at-muted)]">{evolution ? m('s4None') : m('s4Unknown')}</p> : <>
            <ul className="space-y-1.5">{shownChanges.map((item, i) => {
              const mark = item.kind === 'kept' || item.kind === 'removed' ? null : EVOLUTION_MARK[item.kind];
              return <li key={i} className="flex items-start gap-2 text-sm">
                {mark && <span className="mt-0.5 shrink-0 rounded-full border px-1 font-mono at-caption font-bold" style={{ borderColor: mark.color, color: mark.color }}>{mark.label}</span>}
                {item.componentIds.length
                  ? <button type="button" className="text-left text-[var(--at-text)] hover:text-[var(--at-link)] hover:underline" onClick={() => onComponent(item.componentIds[0])}>{item.text}</button>
                  : <span className="text-[var(--at-muted)]">{item.text}</span>}
              </li>;
            })}</ul>
            {changes.length > CHANGES_SHOWN && <Button type="link" size="small" className="mt-2 px-0" aria-expanded={allChanges} onClick={() => setAllChanges(v => !v)}>{m('allChanges')}</Button>}
          </>}
        </Section>
      </div>

      <section aria-labelledby="start-ai" className={`${card} flex flex-col gap-3 sm:flex-row sm:items-center`}>
        <MessageCircleQuestionMark size={22} className="shrink-0 text-[var(--at-link)]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 id="start-ai" className="font-semibold text-[var(--at-text)]">{m('askAi')}</h3>
          <p className="text-sm text-[var(--at-muted)]">{m('askAiBody')}</p>
        </div>
        {/* In a workspace the question opens in the dock beside the page, ready to send; elsewhere on AI Insights. */}
        {askAi
          ? <button type="button" onClick={() => askAi.ask(null, m('question', { name }))} className={askClass}><MessageCircleQuestionMark size={14} aria-hidden="true" />{m('askAi')}</button>
          : <Link to={mentorHref(projectId, m('question', { name }))} className={askClass}><MessageCircleQuestionMark size={14} aria-hidden="true" />{m('askAi')}</Link>}
      </section>
      </>}
    </div>
  </div>;
}
