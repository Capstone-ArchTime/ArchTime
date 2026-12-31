import { useEffect, useState } from 'react';
import { Alert, App, Button, Empty, Modal, Popconfirm, Progress, Select, Skeleton, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { assignPath, getAssignableMembers, getAttempts, getMigrationPreview, getPathProgress, migrateLearner, setLearnerState, unassignPath } from '@/features/onboarding-api';
import type { AssessmentAttempt, LearnerProgress, PathProgress, PathSummary, ProjectMember } from '@/features/onboarding-api';
import {
  assessmentText, outcomeOf, outcomeTag, assignmentStateColor, assignmentStateLabel, behindVersion, canPause, canResume, learnerState, learnerStateLabel, migrationLines,
  progressText, questionMarkText, scoreText, stepMark, struggled, triesText, versionLabel,
} from '@/features/onboarding-view';
import { formatDate } from '@/i18n/format';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  loadFailed: 'Could not load the people of this path.', given: 'Path given.', givenTo: 'Path given to {n} people.', giveFailed: 'Could not give the path. Please retry.',
  takenBack: 'Path taken back.', takeFailed: 'Could not take the path back. Please retry.', person: 'Person', unknown: 'Unknown person', progress: 'Progress', steps: 'Steps',
  stepStates: 'State of each step', step: 'Step', done: 'done', notDone: 'not done, {count} attempts', notDone_one: 'not done, 1 attempt', notStarted: 'not started',
  state: 'State', lastActivity: 'Last activity', takeTitle: 'Take this path back from {name}?', thisPerson: 'this person', takeBody: 'Their progress on it is lost.', takeBack: 'Take back',
  title: 'People on "{title}"', close: 'Close', retry: 'Retry', publishFirst: 'Publish this path to give it to people.', choose: 'Choose people to give this path to',
  everyone: 'Everyone in the workspace already has it', peopleLabel: 'People to give the path to', give: 'Give path', nobody: 'Nobody has this path yet.',
  auto: 'given on joining', version: 'Version', latest: 'Latest published: {version} · {scoring}', moveTo: 'Move to {version}', moveTitle: 'Move {name} to {version}?',
  moveBody: 'They learn {from} now. Nothing changes until you confirm.', move: 'Move', moved: '{name} now learns {version}.', moveFailed: 'Could not move this person. Please retry.',
  pause: 'Pause', resume: 'Resume', paused: 'Path paused: nothing can be recorded until you resume it.', resumed: 'Path resumed.', stateFailed: 'Could not change the state. Please retry.',
  attempts: 'Answers given', noAttempts: 'No answers given yet.', attemptRow: '{when} · {step}: answer {choice}, {result} (try {n})', right: 'right', wrong: 'wrong',
  attemptsFailed: 'Could not load the answers.',
}, {
  loadFailed: 'Không tải được danh sách người học của lộ trình này.', given: 'Đã giao lộ trình.', givenTo: 'Đã giao lộ trình cho {n} người.', giveFailed: 'Không giao được lộ trình. Vui lòng thử lại.',
  takenBack: 'Đã thu hồi lộ trình.', takeFailed: 'Không thu hồi được lộ trình. Vui lòng thử lại.', person: 'Người học', unknown: 'Không rõ người dùng', progress: 'Tiến độ', steps: 'Các bước',
  stepStates: 'Trạng thái từng bước', step: 'Bước', done: 'đã xong', notDone: 'chưa xong, {count} lần thử', notStarted: 'chưa bắt đầu',
  state: 'Trạng thái', lastActivity: 'Hoạt động gần nhất', takeTitle: 'Thu hồi lộ trình này từ {name}?', thisPerson: 'người này', takeBody: 'Tiến độ của họ trên lộ trình sẽ mất.', takeBack: 'Thu hồi',
  title: 'Người học "{title}"', close: 'Đóng', retry: 'Thử lại', publishFirst: 'Hãy xuất bản lộ trình này để giao cho mọi người.', choose: 'Chọn người để giao lộ trình',
  everyone: 'Mọi người trong không gian làm việc đều đã có lộ trình này', peopleLabel: 'Người được giao lộ trình', give: 'Giao lộ trình', nobody: 'Chưa ai có lộ trình này.',
  auto: 'giao khi tham gia', version: 'Phiên bản', latest: 'Bản xuất bản mới nhất: {version} · {scoring}', moveTo: 'Chuyển sang {version}', moveTitle: 'Chuyển {name} sang {version}?',
  moveBody: 'Hiện họ đang học {from}. Chưa có gì thay đổi cho tới khi bạn xác nhận.', move: 'Chuyển', moved: '{name} giờ học {version}.', moveFailed: 'Không chuyển được người này. Vui lòng thử lại.',
  pause: 'Tạm dừng', resume: 'Tiếp tục', paused: 'Đã tạm dừng: người học không ghi nhận được gì cho tới khi bạn cho tiếp tục.', resumed: 'Đã cho tiếp tục.', stateFailed: 'Không đổi được trạng thái. Vui lòng thử lại.',
  attempts: 'Các lần trả lời', noAttempts: 'Chưa có lần trả lời nào.', attemptRow: '{when} · {step}: đáp án {choice}, {result} (lần {n})', right: 'đúng', wrong: 'sai',
  attemptsFailed: 'Không tải được các lần trả lời.',
});

/** F2: every answer one person gave on the path, loaded when their row is opened. */
function Attempts({ projectId, pathId, userId, stepTitle }: { projectId: string; pathId: string; userId: string; stepTitle: (id: string) => string }) {
  const m = useMessages(MSG);
  const [rows, setRows] = useState<AssessmentAttempt[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    getAttempts(projectId, pathId, userId, controller.signal).then(setRows).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [projectId, pathId, userId]);
  if (error) return <p className="text-xs text-[var(--at-danger)]">{m('attemptsFailed')}</p>;
  if (!rows) return <Skeleton active paragraph={{ rows: 1 }} title={false} />;
  if (!rows.length) return <p className="text-xs text-[var(--at-muted)]">{m('noAttempts')}</p>;
  return <div aria-label={m('attempts')}>
    <p className="mb-1 text-xs font-medium">{m('attempts')}</p>
    <ul className="space-y-0.5 text-xs">
      {rows.map(a => <li key={`${a.stepId}-${a.attempt}-${a.at}`} className={a.correct ? 'text-[var(--at-success)]' : 'text-[var(--at-muted)]'}>
        {m('attemptRow', { when: formatDate(a.at), step: stepTitle(a.stepId), choice: a.choice + 1, result: a.correct ? m('right') : m('wrong'), n: a.attempt })}
      </li>)}
    </ul>
  </div>;
}

const STATE_COLOR = { 'not started': 'default', 'in progress': 'blue', finished: 'green' } as const;

/** Who has a path and how far each person has got, and giving it to more people. Only for the project's mentors. */
export default function PathPeopleModal({ projectId, path, onClose, onChanged }: { projectId: string; path: PathSummary; onClose: () => void; onChanged: () => void }) {
  const { message, modal } = App.useApp();
  const [data, setData] = useState<{ progress: PathProgress; members: ProjectMember[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const m = useMessages(MSG);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([getPathProgress(projectId, path.id, controller.signal), getAssignableMembers(projectId, controller.signal)])
      .then(([progress, members]) => setData({ progress, members }))
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(MSG, 'loadFailed')); });
    return () => controller.abort();
  }, [projectId, path.id, attempt]);

  const refresh = () => { setAttempt(a => a + 1); onChanged(); };

  async function give() {
    setBusy(true);
    try {
      await assignPath(projectId, path.id, chosen);
      message.success(chosen.length === 1 ? m('given') : m('givenTo', { n: chosen.length }));
      setChosen([]);
      refresh();
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('giveFailed'));
    } finally {
      setBusy(false);
    }
  }

  /** F1: shows what the move would do, and moves the person only once the mentor confirms. */
  async function previewMove(learner: LearnerProgress, latest: number) {
    const name = learner.name ?? m('thisPerson');
    try {
      const preview = await getMigrationPreview(projectId, path.id, learner.userId, latest);
      modal.confirm({
        title: m('moveTitle', { name, version: versionLabel(preview.toVersion) }),
        content: <div className="space-y-1 text-sm"><p>{m('moveBody', { from: versionLabel(preview.fromVersion) })}</p>{migrationLines(preview).map(line => <p key={line}>{line}</p>)}</div>,
        okText: m('move'),
        onOk: async () => {
          try {
            await migrateLearner(projectId, path.id, learner.userId, preview.fromVersion, preview.toVersion);
            message.success(m('moved', { name, version: versionLabel(preview.toVersion) }));
            refresh();
          } catch (cause) {
            message.error(cause instanceof Error ? cause.message : m('moveFailed'));
          }
        },
      });
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('moveFailed'));
    }
  }

  async function changeState(learner: LearnerProgress, action: 'pause' | 'resume') {
    try {
      await setLearnerState(projectId, path.id, learner.userId, action);
      message.success(action === 'pause' ? m('paused') : m('resumed'));
      refresh();
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('stateFailed'));
    }
  }

  async function takeBack(learner: LearnerProgress) {
    try {
      await unassignPath(projectId, path.id, learner.userId);
      message.success(m('takenBack'));
      refresh();
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('takeFailed'));
    }
  }

  const steps = data?.progress.path.steps ?? [];
  const latest = data?.progress.path.publishedVersion ?? null;
  const stepTitle = (id: string) => steps.find(s => s.id === id)?.title ?? m('step');
  const kindOf = (id: string) => steps.find(s => s.id === id)?.kind;
  const triesOf = (l: LearnerProgress) => triesText(l.steps.filter(s => kindOf(s.stepId) === 'question').map(s => s.attempts));
  const taken = new Set(data?.progress.learners.map(l => l.userId));
  const candidates = (data?.members ?? []).filter(member => !taken.has(member.userId));

  const columns: ColumnsType<LearnerProgress> = [
    { title: m('person'), render: (_, l) => <span>{l.name ?? m('unknown')}<span className="block at-caption text-[var(--at-muted)]">{l.email}{l.assignedBy === 'auto' ? ` · ${m('auto')}` : ''}</span></span> },
    {
      title: m('progress'), render: (_, l) => <div className="min-w-32">
        <Progress percent={l.percent} size="small" showInfo={false} />
        <span className="text-xs text-[var(--at-muted)]">{progressText(l)}</span>
        {scoreText(l.score) && <span className="block at-caption text-[var(--at-muted)]">{scoreText(l.score)}</span>}
        {triesOf(l) && <span className="block at-caption text-[var(--at-muted)]">{triesOf(l)}</span>}
      </div>,
    },
    {
      title: m('version'), render: (_, l) => <div className="flex flex-col items-start gap-1">
        <Tag color={behindVersion(l.version, latest) ? 'orange' : 'default'}>{versionLabel(l.version)}</Tag>
        {latest && behindVersion(l.version, latest) && <Button size="small" onClick={() => void previewMove(l, latest)}>{m('moveTo', { version: versionLabel(latest) })}</Button>}
      </div>,
    },
    {
      title: m('steps'), render: (_, l) => <div className="flex min-w-20 flex-wrap gap-1" role="list" aria-label={m('stepStates')}>
        {l.steps.map((s, i) => {
          const hard = struggled(s.attempts, s.completed);
          const mark = stepMark(s, kindOf(s.stepId), l.score);
          const label = `${i + 1}. ${stepTitle(s.stepId)}: ${s.completed ? questionMarkText(mark, s.attempts) || m('done') : s.attempts ? m('notDone', { count: s.attempts }) : m('notStarted')}`;
          return <Tooltip key={s.stepId} title={label}><span role="listitem" aria-label={label} className={`h-3 w-3 rounded-sm ${mark === 'wrong' ? 'bg-[var(--at-danger)]' : mark === 'answered' ? 'bg-[var(--at-link)]' : s.completed ? 'bg-[var(--at-success)]' : hard ? 'bg-[var(--at-danger)]' : s.attempts ? 'bg-[var(--at-warn)]' : 'bg-[var(--at-line)]'}`} /></Tooltip>;
        })}
      </div>,
    },
    {
      title: m('state'), render: (_, l) => {
        const tag = l.state === 'paused' ? null : outcomeTag(outcomeOf(l, l.score));
        if (tag) return <Tag color={tag.color}>{tag.label}</Tag>;
        if (l.state) return <Tag color={assignmentStateColor(l.state)}>{assignmentStateLabel(l.state)}</Tag>;
        const state = learnerState(l);
        return <Tag color={STATE_COLOR[state]}>{learnerStateLabel(state)}</Tag>;
      },
    },
    { title: m('lastActivity'), render: (_, l) => formatDate(l.lastActivityAt) },
    {
      title: '', align: 'right', render: (_, l) => <div className="flex justify-end gap-1">
        {canPause(l.state) && <Button size="small" onClick={() => void changeState(l, 'pause')}>{m('pause')}</Button>}
        {canResume(l.state) && <Button size="small" onClick={() => void changeState(l, 'resume')}>{m('resume')}</Button>}
        <Popconfirm title={m('takeTitle', { name: l.name ?? m('thisPerson') })} description={m('takeBody')} okText={m('takeBack')} okButtonProps={{ danger: true }} onConfirm={() => void takeBack(l)}>
          <Button size="small" danger>{m('takeBack')}</Button>
        </Popconfirm>
      </div>,
    },
  ];

  return <Modal open title={m('title', { title: path.title })} onCancel={onClose} footer={<Button onClick={onClose}>{m('close')}</Button>} width={1040}>
    {error && <Alert type="error" showIcon title={error} action={<Button onClick={() => { setError(null); setAttempt(a => a + 1); }}>{m('retry')}</Button>} />}
    {!error && !data && <Skeleton active paragraph={{ rows: 4 }} />}
    {data && <div className="space-y-4">
      {latest && <p className="text-xs text-[var(--at-muted)]">{m('latest', { version: versionLabel(latest), scoring: assessmentText(data.progress.path.assessment) })}</p>}
      {path.status !== 'published'
        ? <Alert type="info" showIcon title={m('publishFirst')} />
        : <div className="flex flex-wrap items-center gap-2">
          <Select mode="multiple" className="min-w-72 flex-1" placeholder={candidates.length ? m('choose') : m('everyone')} aria-label={m('peopleLabel')}
            value={chosen} onChange={setChosen} disabled={!candidates.length} optionFilterProp="label"
            options={candidates.map(member => ({ value: member.userId, label: `${member.name} (${member.email})` }))} />
          <Button type="primary" disabled={!chosen.length} loading={busy} onClick={() => void give()}>{m('give')}</Button>
        </div>}
      <Table<LearnerProgress> rowKey="userId" size="small" columns={columns} dataSource={data.progress.learners} pagination={false} scroll={{ x: 960 }}
        expandable={steps.some(s => s.kind === 'question') ? { expandedRowRender: l => <Attempts projectId={projectId} pathId={path.id} userId={l.userId} stepTitle={stepTitle} /> } : undefined}
        locale={{ emptyText: <Empty description={m('nobody')} /> }} />
    </div>}
  </Modal>;
}
