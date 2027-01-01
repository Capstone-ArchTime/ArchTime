import AskMentorButton from '@/components/ask/AskMentorButton';
import { documentFocus } from '@/features/ask-ai';
import type { AskFocus } from '@/features/ask-ai';
import { mentorStore } from '@/features/mentor-store';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, App, Button, Collapse, Progress, Radio, Skeleton, Tag, Tooltip } from 'antd';
import { MAP_KIND, canonicalSummary } from '@/features/canonical-map';
import { ArrowLeft, CheckCircle2, Circle, XCircle } from 'lucide-react';
import FeaturePage from '@/components/FeaturePage';
import { MaterialView } from '@/components/onboarding/MaterialStep';
import { pathDocuments } from '@/features/reader-store';
import { tasksOfStep } from '@/features/learning-materials';
import { fetchTaskBoard } from '@/features/tasks';
import type { Task } from '@/features/tasks';
import { backTo } from '@/components/layout/back-link';
import { projectHref } from '@/features/project-routes';
import WhereToStart from '@/components/onboarding/WhereToStart';
import { evidenceHref } from '@/features/chat-answer';
import { answerStep, completeStep, getLearnerPath, getWorkspaceRefs, reopenStep } from '@/features/onboarding-api';
import type { AnswerResult, LearnerPath, LearnerStep, Progress as PathProgress, Score, WorkspaceRefs } from '@/features/onboarding-api';
import { componentContext, decisionContext, learningHref, mapHref, mentorQuestion } from '@/features/onboarding-context';
import type { MentorSubject, Neighbour } from '@/features/onboarding-context';
import { answerFeedback, assessmentNote, assessmentText, firstOpenStep, kindLabel, outcomeOf, outcomeTag, progressText, refGone, scoreText, versionLabel } from '@/features/onboarding-view';
import { formatDate } from '@/i18n/format';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  loadFailed: 'Could not load this learning path.', saveFailed: 'Could not save your progress. Please retry.', checkFailed: 'Could not check your answer. Please retry.',
  myLearning: 'My learning', learningPath: 'Learning path', retry: 'Retry', openStep: 'Open step {n}', openMap: 'Open the architecture map',
  workspaceOf: 'Workspace: {workspace}', minedTag: 'Mined architecture', minedArch: 'The components in these steps come from the architecture mined from the repository at commit {commit}.',
  componentGone: 'This component is no longer in the diagram.', aComponent: 'A component of the architecture', noDescription: 'No description yet.',
  dependsOn: 'Depends on', dependsNone: 'Nothing: it uses no other component.', usedBy: 'Used by', usedNone: 'No other component depends on it.',
  decisionsAbout: 'Accepted design decisions about it', noneYet: 'None recorded yet.', seeCommit: 'See what this commit changed',
  decisionGone: 'This decision is no longer in the workspace.', aDecision: 'A design decision', context: 'Context', decision: 'Decision', alternatives: 'Alternatives considered', consequences: 'Consequences',
  concerns: 'Components it concerns', restsOn: 'What it rests on', noSources: 'No commits or evidence attached yet.',
  done: 'Done.', doneOn: 'Done on {date}.', markDone: 'Mark as done', rightAnswer: 'The right answer', checkAnswer: 'Check my answer',
  tried: 'You have tried {count} times so far.', tried_one: 'You have tried 1 time so far.', why: 'Why', defaultDescription: 'A learning path from your mentors.',
  progressLabel: 'Your progress on this path', progress: 'Your progress', whichArch: 'Which architecture these steps refer to', draftDiagram: 'Draft component diagram',
  confirmed: 'The components in these steps are the reference architecture. {summary}', unconfirmed: 'The components in these steps come from a diagram no project manager has confirmed yet; ask your mentor if something looks off.',
  notPassedTitle: 'You completed every step, but did not reach the pass mark', notPassedBody: 'Open the questions you got wrong and answer them again where tries are left, or talk to your mentor.', passedTitle: 'You completed this path and passed', seeTask: 'Task {key}', related: 'Pages that go with this step',
  finishedTitle: 'You finished this path', finishedBody: 'You can open any step again to review it.', stepDone: 'Done', stepWrong: 'Finished, answered wrong', notDone: 'Not done yet', sourceGone: 'Source gone', outdated: 'May be outdated',
  askMentor: 'Ask the AI mentor about this', markNotDone: 'Mark as not done', askAgain: 'Answer it again',
  whereToStart: 'Where to start in this workspace: reading order and parts that change often',
  pausedTitle: 'Your mentor paused this path', pausedBody: 'You can read the steps, but nothing is recorded until your mentor resumes it.',
  triesLeftNow: '{count} tries left.', triesLeftNow_one: '1 try left.', scoring: 'How the questions are scored: {text}', versionOf: 'Path version: {version}',
}, {
  loadFailed: 'Không tải được lộ trình học này.', saveFailed: 'Không lưu được tiến độ. Vui lòng thử lại.', checkFailed: 'Không kiểm tra được câu trả lời. Vui lòng thử lại.',
  myLearning: 'Việc học của tôi', learningPath: 'Lộ trình học', retry: 'Thử lại', openStep: 'Mở bước {n}', openMap: 'Mở bản đồ kiến trúc',
  workspaceOf: 'Workspace: {workspace}', minedTag: 'Kiến trúc đã mining', minedArch: 'Các thành phần trong lộ trình này lấy từ kiến trúc đã mining của repository ở commit {commit}.',
  componentGone: 'Thành phần này không còn trong sơ đồ.', aComponent: 'Một thành phần của kiến trúc', noDescription: 'Chưa có mô tả.',
  dependsOn: 'Phụ thuộc vào', dependsNone: 'Không có: nó không dùng thành phần nào khác.', usedBy: 'Được dùng bởi', usedNone: 'Không thành phần nào khác phụ thuộc vào nó.',
  decisionsAbout: 'Các quyết định thiết kế đã chấp nhận về nó', noneYet: 'Chưa ghi nhận.', seeCommit: 'Xem commit này đã thay đổi gì',
  decisionGone: 'Quyết định này không còn trong không gian làm việc.', aDecision: 'Một quyết định thiết kế', context: 'Bối cảnh', decision: 'Quyết định', alternatives: 'Các phương án đã cân nhắc', consequences: 'Hệ quả',
  concerns: 'Các thành phần liên quan', restsOn: 'Căn cứ của nó', noSources: 'Chưa đính kèm commit hay bằng chứng nào.',
  done: 'Đã xong.', doneOn: 'Đã xong ngày {date}.', markDone: 'Đánh dấu đã xong', rightAnswer: 'Đáp án đúng', checkAnswer: 'Kiểm tra câu trả lời',
  tried: 'Bạn đã thử {count} lần.', why: 'Vì sao', defaultDescription: 'Một lộ trình học từ mentor của bạn.',
  progressLabel: 'Tiến độ của bạn trên lộ trình này', progress: 'Tiến độ của bạn', whichArch: 'Kiến trúc mà các bước này nói tới', draftDiagram: 'Sơ đồ thành phần nháp',
  confirmed: 'Các thành phần trong các bước này là kiến trúc tham chiếu. {summary}', unconfirmed: 'Các thành phần trong các bước này lấy từ sơ đồ chưa được quản lý dự án xác nhận; hãy hỏi mentor nếu thấy điều gì không đúng.',
  notPassedTitle: 'Bạn đã làm xong mọi bước nhưng chưa đủ điểm đạt', notPassedBody: 'Hãy mở lại các câu trả lời sai và trả lời lại nếu còn lượt, hoặc trao đổi với mentor.', passedTitle: 'Bạn đã hoàn thành và đạt lộ trình này', seeTask: 'Task {key}', related: 'Các trang đi cùng bước này',
  finishedTitle: 'Bạn đã hoàn thành lộ trình này', finishedBody: 'Bạn có thể mở lại bất kỳ bước nào để ôn tập.', stepDone: 'Đã xong', stepWrong: 'Đã xong, trả lời sai', notDone: 'Chưa xong', sourceGone: 'Nguồn đã mất', outdated: 'Có thể đã cũ',
  askMentor: 'Hỏi mentor AI về bước này', markNotDone: 'Đánh dấu chưa xong', askAgain: 'Trả lời lại',
  whereToStart: 'Bắt đầu từ đâu trong không gian làm việc này: thứ tự đọc và chỗ hay thay đổi',
  pausedTitle: 'Mentor đã tạm dừng lộ trình này', pausedBody: 'Bạn vẫn đọc được các bước, nhưng chưa ghi nhận được gì cho tới khi mentor cho tiếp tục.',
  triesLeftNow: 'Còn {count} lần thử.', scoring: 'Cách chấm câu hỏi: {text}', versionOf: 'Phiên bản lộ trình: {version}',
});

const reference = 'border border-[var(--at-line)] bg-[var(--at-panel-2)] p-3 text-sm space-y-2';
const heading = 'at-label uppercase text-[var(--at-muted)]';
const link = 'text-[var(--at-link)] hover:text-[var(--at-link-hover)] hover:underline';
const GuidedTour = lazy(()=>import('@/components/onboarding/GuidedTour'));
const anchor = (stepId: string) => `learning-step-${stepId}`;

/** A labelled block of an ADR's text; nothing when the ADR leaves it empty. */
function Section({ title, text }: { title: string; text: string }) {
  if (!text.trim()) return null;
  return <div><p className={heading}>{title}</p><p className="text-sm text-[var(--at-muted)] whitespace-pre-wrap">{text}</p></div>;
}

/** One path given to the signed-in person, step by step: read, look, answer, mark done. Only their own progress is ever shown. */
export default function LearningPath() {
  const { projectId = '', pathId = '' } = useParams();
  const [params] = useSearchParams();
  const wantedStep = params.get('step');
  const { message } = App.useApp();
  const m = useMessages(MSG);
  const [loaded, setLoaded] = useState<{ path: LearnerPath; progress: PathProgress; score?: Score } | null>(null);
  const [refs, setRefs] = useState<WorkspaceRefs | null>(null);
  /** The Jira tasks of the workspace; undefined until they are known, null when they could not be read. */
  const [tasks, setTasks] = useState<Task[] | null>();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tour,startTour]=useState<number>();
  const [open, setOpen] = useState<string[]>([]);
  const [choices, setChoices] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Record<string, AnswerResult>>({});
  const [busy, setBusy] = useState<string | null>(null);
  /** A step to bring into view once it has been opened (from ?step= or from a link to another step). */
  const scrollTo = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getLearnerPath(projectId, pathId, controller.signal),
      // The workspace behind the ids is a convenience: without it the steps still read.
      getWorkspaceRefs(projectId, controller.signal).catch(() => null),
    ]).then(([learner, workspace]) => {
      setLoaded(learner);
      setRefs(workspace);
      const asked = learner.path.steps.find(step => step.id === wantedStep);
      const first = firstOpenStep(learner.path.steps);
      const start = asked ?? learner.path.steps[first];
      setOpen(start ? [start.id] : []);
      if (asked) scrollTo.current = asked.id;
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(MSG, 'loadFailed'));
    });
    return () => controller.abort();
  }, [projectId, pathId, wantedStep, attempt]);

  useEffect(() => {
    const controller = new AbortController();
    fetchTaskBoard(projectId, controller.signal).then(board => setTasks(board.tasks)).catch(() => { if (!controller.signal.aborted) setTasks(null); });
    return () => controller.abort();
  }, [projectId]);

  useEffect(() => {
    const id = scrollTo.current;
    if (!id || !open.includes(id)) return;
    scrollTo.current = null;
    document.getElementById(anchor(id))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [open, loaded]);

  /** Opens another step of this path (a decision or component that has its own step) and brings it into view. */
  function openStep(stepId: string) {
    scrollTo.current = stepId;
    setOpen(prev => (prev.includes(stepId) ? [...prev] : [...prev, stepId]));
  }

  /** Applies a change to one step, and opens the next one still to do when this one has just been finished. */
  function update(stepId: string, progress: PathProgress, change: (step: LearnerStep) => LearnerStep, finished: boolean, score?: Score) {
    setLoaded(prev => {
      if (!prev) return prev;
      const steps = prev.path.steps.map(step => (step.id === stepId ? change(step) : step));
      if (finished) {
        const next = firstOpenStep(steps);
        // An answered question stays open: its result and the reason are read before going on.
        const answered = steps.some(step => step.id === stepId && step.kind === 'question') ? [stepId] : [];
        setOpen(next >= 0 ? [...answered, steps[next].id] : answered);
      }
      return { progress, path: { ...prev.path, steps }, score: score ?? prev.score };
    });
  }

  async function markDone(step: LearnerStep) {
    setBusy(step.id);
    try {
      const progress = await completeStep(projectId, pathId, step.id);
      update(step.id, progress, s => ({ ...s, progress: { ...s.progress, completed: true, completedAt: s.progress.completedAt ?? new Date().toISOString() } }), true);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('saveFailed'));
    } finally {
      setBusy(null);
    }
  }

  /** Makes a step not done again; a question goes back to unanswered, its answer and explanation hidden. The step stays open. */
  async function reopen(step: LearnerStep) {
    setBusy(step.id);
    try {
      const progress = await reopenStep(projectId, pathId, step.id);
      setResults(({ [step.id]: _result, ...rest }) => rest);
      setChoices(({ [step.id]: _choice, ...rest }) => rest);
      update(step.id, progress, s => ({
        ...s,
        progress: { ...s.progress, completed: false, completedAt: null },
        question: s.question ? { prompt: s.question.prompt, options: s.question.options } : s.question,
      }), false);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('saveFailed'));
    } finally {
      setBusy(null);
    }
  }

  async function check(step: LearnerStep) {
    const choice = choices[step.id];
    if (choice === undefined) return;
    setBusy(step.id);
    try {
      const result = await answerStep(projectId, pathId, step.id, choice);
      setResults(prev => ({ ...prev, [step.id]: result }));
      update(step.id, result.progress, s => ({
        ...s,
        progress: {
          completed: result.completed, attempts: result.attempts, completedAt: result.completed ? s.progress.completedAt ?? new Date().toISOString() : s.progress.completedAt,
          attemptsLeft: result.attemptsLeft ?? null, correct: result.completed ? result.correct : null,
        },
        // The server sends the answer only when the path's settings allow it (F2).
        question: s.question && result.correctIndex !== undefined ? { ...s.question, correctIndex: result.correctIndex, explanation: result.explanation } : s.question,
      }), result.completed, result.score);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('checkFailed'));
    } finally {
      setBusy(null);
    }
  }

  const back = <Link to="/learning" className="inline-flex items-center gap-1 text-sm text-[var(--at-link)]"><ArrowLeft size={14} aria-hidden="true" />{m('myLearning')}</Link>;

  if (error) {
    return <FeaturePage title={m('learningPath')} description="" demo={false} actions={back}>
      <Alert type="error" showIcon title={error} action={<Button onClick={() => { setError(null); setAttempt(a => a + 1); }}>{m('retry')}</Button>} />
    </FeaturePage>;
  }
  if (!loaded) return <FeaturePage title={m('learningPath')} description="" demo={false} actions={back}><Skeleton active paragraph={{ rows: 6 }} /></FeaturePage>;

  const { path, progress, score } = loaded;
  const finished = progress.total > 0 && progress.done === progress.total;
  const outcome = outcomeOf(progress, score), tag = outcomeTag(outcome);
  const paused = path.state === 'paused';
  /** Pages opened from a step offer the way back to that step, so the learner picks up where they left. */
  const returnTo = (step: LearnerStep) => backTo(learningHref(projectId, pathId, step.id), path.title);
  const hasQuestions = path.steps.some(s => s.kind === 'question');
  const stepNumber = (stepId: string) => path.steps.findIndex(s => s.id === stepId) + 1;

  /** A name that opens the step about it when this path has one, else plain text. */
  function toStep(stepId: string | undefined, text: ReactNode) {
    if (!stepId) return <span className="text-[var(--at-text)]">{text}</span>;
    return <button type="button" className={link} onClick={() => openStep(stepId)} title={m('openStep', { n: stepNumber(stepId) })}>{text}</button>;
  }
  const componentStep = (componentId: string) => path.steps.find(s => s.kind === 'component' && s.componentId === componentId)?.id;
  const decisionStep = (adrId: string) => path.steps.find(s => s.kind === 'adr' && s.adrId === adrId)?.id;

  function neighbours(title: string, list: Neighbour[], empty: string) {
    return <div>
      <p className={heading}>{title}</p>
      {list.length
        ? <ul className="mt-1 space-y-0.5">{list.map((n, i) => <li key={`${n.id}-${i}`}>{toStep(componentStep(n.id), n.name)}{n.label && <span className="text-[var(--at-muted)]"> · {n.label}</span>}</li>)}</ul>
        : <p className="text-[var(--at-muted)]">{empty}</p>}
    </div>;
  }

  /** An uploaded document is asked about as in the reader: by its file. */
  const stepFocus = (step: LearnerStep): AskFocus => (step.material?.source === 'upload' && step.material.fileId
    ? documentFocus({ fileId: step.material.fileId, name: step.material.name || step.title, stepId: step.id }, pathId) : { kind: 'learning', id: step.id, name: step.title, pathId });

  function details(step: LearnerStep) {
    if (step.kind === 'material') return <div className={reference}><MaterialView projectId={projectId} material={step.material} siblings={pathDocuments(path.steps)} pathId={pathId} /></div>;
    const hash = step.revision.commit ? step.revision.commit.slice(0, 7) : '';
    if (step.kind === 'component') {
      const context = refs ? componentContext(refs, step.componentId) : null;
      if (!context) {
        // When the server already flagged the component as removed, the alert above says so.
        if (refGone(step.assessment)) return null;
        return <div className={reference}><p className="font-medium">{refs ? m('componentGone') : m('aComponent')}</p></div>;
      }
      const { component, incoming, outgoing, decisions } = context;
      return <div className={reference}>
        <p className="font-medium">{component.name}<Tag className="ml-2">{component.kind}</Tag></p>
        <p className="text-[var(--at-muted)] whitespace-pre-wrap">{component.description || <span className="text-[var(--at-muted)]">{m('noDescription')}</span>}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {neighbours(m('dependsOn'), outgoing, m('dependsNone'))}
          {neighbours(m('usedBy'), incoming, m('usedNone'))}
        </div>
        <div>
          <p className={heading}>{m('decisionsAbout')}</p>
          {decisions.length
            ? <ul className="mt-1 space-y-0.5">{decisions.map(d => <li key={d.id}>{toStep(decisionStep(d.id), <><span className="font-mono">{d.label}</span> · {d.title}</>)}</li>)}</ul>
            : <p className="text-[var(--at-muted)]">{m('noneYet')}</p>}
        </div>
      </div>;
    }
    if (step.kind === 'commit') {
      return <div className={reference}>
        <p className="font-medium"><span className="font-mono text-[var(--at-link)]">{hash}</span>{step.commitTitle ? ` · ${step.commitTitle}` : ''}</p>
        {hash && <Link to={evidenceHref(projectId, hash)} state={returnTo(step)} className={`text-xs ${link}`}>{m('seeCommit')}</Link>}
      </div>;
    }
    if (step.kind === 'adr' || (step.kind==='tour' && step.adrId)) {
      const context = refs ? decisionContext(projectId, refs, step.adrId) : null;
      if (!context) {
        if (refGone(step.assessment)) return null;
        return <div className={reference}><p className="font-medium">{refs ? m('decisionGone') : m('aDecision')}</p></div>;
      }
      const { decision, label, components, sources } = context;
      return <div className={reference}>
        <p className="font-medium"><span className="font-mono">{label}</span> · {decision.title}<Tag className="ml-2" color={decision.status === 'Accepted' ? 'green' : decision.status === 'Deprecated' ? 'default' : 'gold'}>{decision.status}</Tag></p>
        <Section title={m('context')} text={decision.context} />
        <Section title={m('decision')} text={decision.decision} />
        <Section title={m('alternatives')} text={decision.alternatives} />
        <Section title={m('consequences')} text={decision.consequences} />
        {components.length > 0 && <div>
          <p className={heading}>{m('concerns')}</p>
          <p>{components.map((c, i) => <span key={c.id}>{i > 0 && ', '}{toStep(componentStep(c.id), c.name)}</span>)}</p>
        </div>}
        <div>
          <p className={heading}>{m('restsOn')}</p>
          {sources.length
            ? <ul className="mt-1 space-y-0.5">{sources.map((s, i) => <li key={`${s.kind}-${i}`}>
              {s.href ? <Link to={s.href} state={returnTo(step)} className={`font-mono ${link}`}>{s.label}</Link> : <span className="text-[var(--at-muted)]">{s.label}</span>}
              {s.title && <span className="text-[var(--at-muted)]"> · {s.title}</span>}
              {s.date && <span className="text-[var(--at-muted)]"> · {formatDate(s.date)}</span>}
            </li>)}</ul>
            : <p className="text-[var(--at-muted)]">{m('noSources')}</p>}
        </div>
      </div>;
    }
    return null;
  }

  /** The pages of the workspace that go with a step; each offers the way back to it. */
  function related(step: LearnerStep) {
    const keys = tasks === undefined ? [] : tasksOfStep(tasks, [step.title, step.body], step.commitTitle, step.kind === 'commit' ? step.revision.commit ?? undefined : undefined);
    return <nav aria-label={m('related')} className="flex flex-wrap gap-x-4 gap-y-1">
      <Link to={mapHref(projectId, refs, step.kind === 'component' ? step.componentId : undefined)} state={returnTo(step)} className={`text-xs ${link}`}>{m('openMap')}</Link>
      {keys.map(key => <Link key={key} to={projectHref(projectId, '/tasks', { task: key })} state={returnTo(step)} className={`text-xs ${link}`}>{m('seeTask', { key })}</Link>)}
    </nav>;
  }

  /** What the AI mentor is asked about this step, from what the page knows of it. */
  function subject(step: LearnerStep): MentorSubject {
    const component = step.kind === 'component' && refs ? refs.components.find(c => c.id === step.componentId) : undefined;
    const decision = step.kind === 'adr' && refs ? decisionContext(projectId, refs, step.adrId) : null;
    return {
      kind: step.kind, title: step.title,
      ...(component ? { componentName: component.name } : {}),
      ...(decision ? { decision: { label: decision.label, title: decision.decision.title } } : {}),
      ...(step.kind === 'commit' && step.revision.commit ? { commit: { hash: step.revision.commit, title: step.commitTitle } } : {}),
      ...(step.material ? { documentName: step.material.name } : {}),
      ...(step.question ? { prompt: step.question.prompt } : {}),
    };
  }

  function action(step: LearnerStep) {
    const done = step.progress.completed;
    const undo = (label: string) => <Button size="small" disabled={paused} loading={busy === step.id} onClick={() => void reopen(step)}>{label}</Button>;
    if (step.kind !== 'question' || !step.question) {
      return done
        ? <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-[var(--at-success)]">{step.progress.completedAt ? m('doneOn', { date: formatDate(step.progress.completedAt) }) : m('done')}</p>
          {undo(m('markNotDone'))}
        </div>
        : <Button type="primary" disabled={paused} loading={busy === step.id} onClick={() => void markDone(step)}>{m('markDone')}</Button>;
    }
    const question = step.question;
    // After a reload the last answer is told again from the saved progress.
    const result = results[step.id] ?? (done && step.progress.attempts > 0 && typeof step.progress.correct === 'boolean'
      ? { correct: step.progress.correct, attempts: step.progress.attempts, attemptsLeft: step.progress.attemptsLeft } : undefined);
    return <div className="space-y-3">
      <p className="font-medium">{question.prompt}</p>
      <Radio.Group value={choices[step.id]} disabled={done || paused || busy === step.id} onChange={e => setChoices(prev => ({ ...prev, [step.id]: e.target.value as number }))} className="flex flex-col gap-2">
        {question.options.map((option, i) => (
          <Radio key={i} value={i}>{option}{question.correctIndex === i && <CheckCircle2 size={14} className="inline ml-2 text-[var(--at-success)]" aria-label={m('rightAnswer')} />}</Radio>
        ))}
      </Radio.Group>
      {!done && <Button type="primary" disabled={paused || choices[step.id] === undefined} loading={busy === step.id} onClick={() => void check(step)}>{m('checkAnswer')}</Button>}
      {result && <Alert type={answerFeedback(result).type} showIcon title={answerFeedback(result).text} />}
      {!result && !done && step.progress.attempts > 0 && <p className="text-xs text-[var(--at-muted)]">{m('tried', { count: step.progress.attempts })}</p>}
      {!result && !done && typeof step.progress.attemptsLeft === 'number' && <p className="text-xs text-[var(--at-muted)]">{m('triesLeftNow', { count: step.progress.attemptsLeft })}</p>}
      {question.explanation && question.correctIndex !== undefined && <Alert type={step.progress.correct === false ? 'info' : 'success'} showIcon title={m('why')} description={<span className="whitespace-pre-wrap">{question.explanation}</span>} />}
      {done && step.progress.attemptsLeft !== 0 && undo(m('askAgain'))}
    </div>;
  }

  return <FeaturePage title={path.title} description={path.description || m('defaultDescription')} demo={false} actions={back}>
    <div className="border border-[var(--at-line)] bg-[var(--at-panel)] p-5 space-y-2" aria-label={m('progressLabel')}>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-[var(--at-muted)]">{m('progress')}</p><p className="text-sm font-mono">{progressText(progress)}</p></div>
      <Progress percent={progress.percent} status={finished ? 'success' : 'active'} />
      {(tag || scoreText(score)) && <p className="flex flex-wrap items-center gap-2 text-sm">{tag && <Tag color={tag.color} className="!m-0">{tag.label}</Tag>}{scoreText(score)}</p>}
      {hasQuestions && path.assessment && <p className="text-xs text-[var(--at-muted)]">{m('scoring', { text: assessmentText(path.assessment) })}</p>}
      {path.version != null && <p className="text-xs text-[var(--at-muted)]">{m('versionOf', { version: versionLabel(path.version) })}</p>}
    </div>
    {paused && <Alert type="warning" showIcon title={m('pausedTitle')} description={m('pausedBody')} />}
    {refs?.architecture?.source === 'mined' ? <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--at-muted)]" aria-label={m('whichArch')}>
      <Tag color="blue">{m('minedTag')}</Tag>
      <span className="font-medium text-[var(--at-text-strong)]">{m('workspaceOf', { workspace: refs.architecture.workspace.name })}</span>
      <span>{m('minedArch', { commit: refs.architecture.snapshot?.hash ?? '?' })}</span>
    </div>
    : refs?.canonical && <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--at-muted)]" aria-label={m('whichArch')}>
      {refs.architecture && <span className="font-medium text-[var(--at-text-strong)]">{m('workspaceOf', { workspace: refs.architecture.workspace.name })}</span>}
      <Tooltip title={MAP_KIND.canonical.description}>
        <Tag color={refs.canonical.confirmed ? MAP_KIND.canonical.color : 'gold'}>{refs.canonical.confirmed ? MAP_KIND.canonical.label : m('draftDiagram')}</Tag>
      </Tooltip>
      <span>{refs.canonical.confirmed
        ? m('confirmed', { summary: canonicalSummary(refs.canonical) })
        : m('unconfirmed')}</span>
    </div>}
    {finished && <Alert type={outcome === 'not_passed' ? 'warning' : 'success'} showIcon title={m(outcome === 'not_passed' ? 'notPassedTitle' : outcome === 'passed' ? 'passedTitle' : 'finishedTitle')} description={m(outcome === 'not_passed' ? 'notPassedBody' : 'finishedBody')} />}
    {/* Facts from the code beside the mentor's path; folded so the path stays the main thing on the page. */}
    {path.steps.some(s=>s.tour) && <Button type="primary" onClick={()=>startTour(Math.max(0,firstOpenStep(path.steps)))}>
      {m.language==='vi'?'Bắt đầu hướng dẫn C4':'Start guided C4 tour'}
    </Button>}
    {tour!==undefined && <Suspense fallback={<Skeleton active/>}>
      <GuidedTour key={path.id} path={path} start={tour} vi={m.language==='vi'} close={()=>startTour(undefined)} action={action} details={details}/>
    </Suspense>}
    <Collapse size="small" items={[{ key: 'start', label: m('whereToStart'), children: <WhereToStart projectId={projectId} /> }]} />
    <Collapse
      activeKey={open}
      onChange={keys => {
        const active = Array.isArray(keys) ? keys : [keys];
        const focus = mentorStore.get(projectId).focus;
        if (focus?.value.kind === 'learning' && !active.includes(focus.value.id)) mentorStore.setFocus(projectId, focus.page, null);
        setOpen(active);
      }}
      items={path.steps.map((step, i) => {
        const note = assessmentNote(step.assessment);
        return {
          key: step.id,
          label: <span id={anchor(step.id)} className="flex flex-wrap items-center gap-2 scroll-mt-4">
            {step.progress.completed && step.progress.correct === false ? <XCircle size={18} className="text-[var(--at-warn)]" aria-label={m('stepWrong')} /> : step.progress.completed ? <CheckCircle2 size={18} className="text-[var(--at-success)]" aria-label={m('stepDone')} /> : <Circle size={18} className="text-[var(--at-muted)]" aria-label={m('notDone')} />}
            <span className="font-medium">{i + 1}. {step.title}</span>
            <Tag>{kindLabel(step.kind)}</Tag>
            {note && <Tag color={note.level === 'error' ? 'red' : 'orange'}>{note.level === 'error' ? m('sourceGone') : m('outdated')}</Tag>}
          </span>,
          children: <div className="space-y-3">
            {note && <Alert type={note.level} showIcon title={note.text} />}
            {step.tour && <Button onClick={()=>startTour(stepNumber(step.id)-1)}>{m.language==='vi'?'Mở hướng dẫn':'Open tour'} · {step.tour.label}</Button>}
            {step.body && <p className="text-sm whitespace-pre-wrap">{step.body}</p>}
            {details(step)}
            {related(step)}
            <div className="flex flex-wrap items-start justify-between gap-3">
              {action(step)}
              <AskMentorButton label={m('askMentor')} focus={stepFocus(step)} question={mentorQuestion(subject(step))} />
            </div>
          </div>,
        };
      })}
    />
  </FeaturePage>;
}
