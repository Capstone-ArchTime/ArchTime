import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, App, Button, Checkbox, Input, InputNumber, Popconfirm, Radio, Segmented, Select, Skeleton, Tag } from 'antd';
import { ArrowDown, ArrowLeft, ArrowUp, ListOrdered, Map as MapIcon, Network, PenLine, Plus, Trash2 } from 'lucide-react';
import { apiC4Source } from '@/features/c4/source';
import { autoTour } from '@/features/c4/autotour';
import TourEditor from '@/components/onboarding/TourEditor';
import { MaterialEditor } from '@/components/onboarding/MaterialStep';
import { blankMaterial } from '@/features/learning-materials';
import FeaturePage, { featurePanel } from '@/components/FeaturePage';
import { ApiError } from '@/api/client';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { createPath, getCommitChoices, getPath, getWorkspaceRefs, savePath } from '@/features/onboarding-api';
import { applyPathDraft, getAiPathDraft, getPathDraft, sentenceLabel } from '@/features/onboarding-guide';
import type { ServerPathDraft } from '@/features/onboarding-guide';
import type { ArchitectureBasis, AssessmentSettings, CommitChoice, MentorPath, RevealAnswers, StepAssessment, WorkspaceRefs } from '@/features/onboarding-api';
import {
  DEFAULT_ASSESSMENT, MAX_STEPS, STEP_KINDS, addOption, assessmentNote, checkDraft, draftFromPath, kindLabel, moveStep, newDraft, newStep, payloadFromDraft,
  problemsByStep, refGone, removeOption, versionLabel,
} from '@/features/onboarding-view';
import type { DraftStep, FieldProblems, PathDraft } from '@/features/onboarding-view';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';
import type { Params } from '@/i18n';

const MSG = defineMessages({
  notInDiagram: '{id} (not in the diagram any more)', notInWorkspace: '{id} (not in the workspace any more)', notInHistory: '{hash} (no longer in the history)',
  step: 'Step {n}', kindOf: 'Kind of step {n}', new: 'New', moveUp: 'Move step {n} up', moveDown: 'Move step {n} down', removeTitle: 'Remove step {n}?',
  removeBody: 'People who have this path lose their progress on this step.', remove: 'Remove', removeStep: 'Remove step {n}',
  chooseOtherComponent: 'Choose another component below, or remove this step.', chooseOtherAdr: 'Choose another design decision below, or remove this step.',
  chooseOtherCommit: 'Choose another commit below to bring this step up to date.', checked: 'I have checked this step against the current version: mark it up to date when I save', updateMap: 'Update this step to the current map when I save',
  titleOf: 'Title of step {n}', titlePlaceholder: 'Title, for example: How billing is split from orders', notesOf: 'Notes for step {n}', notesPlaceholder: 'What should the learner read or look at, and why does it matter?',
  componentOf: 'Component of step {n}', chooseComponent: 'Choose a component', noComponents: 'This workspace has no components in its diagram yet',
  adrOf: 'Design decision of step {n}', chooseAdr: 'Choose a design decision', noAdrs: 'This workspace has no design decisions yet',
  commitOf: 'Commit of step {n}', chooseCommit: 'Choose a commit', noCommits: 'No commits have been mined in this workspace yet',
  questionOf: 'Question of step {n}', question: 'The question', answers: 'Answers: select the right one', answerRight: 'Answer {i} of step {n} is the right one', answerOf: 'Answer {i} of step {n}', answer: 'Answer {i}',
  removeAnswer: 'Remove answer {i} of step {n}', addAnswer: 'Add an answer', explanationOf: 'Explanation of step {n}', explanation: 'Why that answer is right (shown after the learner answers correctly)',
  loadFailed: 'Could not load this learning path.', needsAttention: 'Some fields need attention before this can be saved.', created: 'Learning path created.', saved: 'Learning path saved.',
  saveFailed: 'Could not save the learning path. Please retry.', loadLatestTitle: 'Load the latest version?', loadLatestBody: 'Your unsaved changes will be discarded. Copy anything you want to keep before continuing.',
  discardLoad: 'Discard and load latest', managePaths: 'Manage paths', newTitle: 'New learning path', editTitle: 'Edit learning path',
  description: 'Steps explain components, commits and design decisions of this workspace, and check understanding with questions.', onlyMaintainers: 'Only owners and project managers of a workspace can write its learning paths.', retry: 'Retry',
  conflictTitle: 'Not saved: someone else changed this path', conflictKept: '{conflict} Your changes are kept here but were not saved.', loadLatest: 'Load latest version', about: 'About this path',
  title: 'Title', titleExample: 'For example: Week 1, the billing core', descriptionLabel: 'Description', descriptionPlaceholder: 'Who is this for, and what will they know afterwards?',
  whoSees: 'Who can see it', draftOnly: 'Draft: only you', publishedGiven: 'Published: people it is given to', steps: 'Steps', stepsOf: '{n} of {max}', addStep: 'Add a step',
  makeDraft: 'Draft from the code', makeDraftTip: 'Write the steps from the code and its Git history, in reading order, with the accepted decisions. No AI is used and nothing is saved until you save.',
  replaceTitle: 'Replace the {n} steps with a draft?', replaceText: 'The current steps are replaced; the title and description are kept. You can still leave without saving.', replace: 'Replace', cancel: 'Cancel',
  draftMade: '{n} steps drafted from snapshot {version}. Read them, add your own explanations and questions, then publish.',
  draftSkipped: 'Left out, no file under their paths: {list}.', draftUnmapped: '{count} files of the snapshot are under no component\'s paths.', draftUnmapped_one: '1 file of the snapshot is under no component\'s paths.',
  draftDropped: '{count} more steps did not fit under the limit.', draftNoHistory: 'How often the code changed is missing: the server no longer has the clone (scan the repository again).',
  draftNeedsDiagram: 'This workspace has no architecture to draft from yet: analyze the repository, or map the components of the drawn diagram to their folders.',
  basisDiagram: 'Written against the component diagram drawn for the workspace {workspace}.', basisMined: 'Written against the architecture mined from the workspace {workspace} at commit {commit}: {count} components. Component steps, the draft and the AI\'s questions are about these components.', basisMined_one: 'Written against the architecture mined from the workspace {workspace} at commit {commit}: 1 component.', basisNone: 'The workspace {workspace} has no architecture yet: analyze the repository (or draw its component diagram) before drafting from the code or with AI.', draftFailed: 'Could not draft the steps.',
  makeTour: 'Tour from the diagrams', makeTourTip: 'Add C4 tour steps written from this snapshot\'s diagrams: the system at a glance, its busiest line, the main container, its most connected components and one API followed to the data. No AI is used and nothing is saved until you save.',
  tourMade: '{n} tour steps added at the start, from commit {commit}. Each opens the diagram on its target; add your own explanation where it helps.', tourNone: 'The diagrams of this workspace are not ready yet: analyze the repository first.', tourFull: 'Only {n} of the tour steps fit under the limit of {max}.',
  noSteps: 'No steps yet. Add a component, a commit, a design decision or a question to start.', notSaved: 'Not saved yet.', revision: 'Revision {n}', unsaved: ' · unsaved changes', savedTag: ' · saved',
  discard: 'Discard changes', create: 'Create path', save: 'Save',
  autoAssign: 'Give it to everyone who joins', autoAssignHint: 'People who join this workspace get this path by themselves. Those already here do not: give it to them under People.', autoAssignDraft: 'It starts once the path is published.',
  scoring: 'Check questions', passMark: 'Pass mark (%)', noPassMark: 'No pass mark', maxTries: 'Answers allowed per question', anyTries: 'No limit',
  reveal: 'Show the right answer', revealAfterCorrect: 'Once answered right', revealAfterFinal: 'Once finished (right, or out of answers)', revealNever: 'Never, to learners',
  scoringTip: 'A limit on answers stops learners from trying every option until one is right.',
  aiDraft: 'Write with AI', aiDraftTip: 'The same draft, plus explanations and a check question for each component written by the AI model your organization allows. Only names, file paths and counts are sent, no source code. Uses AI credit; nothing is saved until you save.',
  aiReplaceTitle: 'Replace the {n} steps with an AI-written draft?', aiMade: 'The AI ({model}) wrote {facts} FACT, {inferences} INFERENCE and {unknowns} UNKNOWN sentences and {questions} questions.',
  aiLegend: 'FACT: from the code facts. INFERENCE: a guess, check it. UNKNOWN: the facts do not say; ask the team. Edit or delete every sentence before you publish.',
  aiDropped: '{count} sentences or questions were left out because they named a file, commit or component this workspace does not have:', aiDropped_one: '1 sentence or question was left out because it named a file, commit or component this workspace does not have:',
  aiNoAnswer: 'The model gave no usable answer. Try again or choose another model.', aiFailed: 'The AI could not write the draft.', aiExternal: 'This model runs outside your organization\'s network.',
  inferences: '{count} sentences are INFERENCE or UNKNOWN', inferences_one: '1 sentence is INFERENCE or UNKNOWN', publishedVersion: ' · learners get {version}',
}, {
  notInDiagram: '{id} (không còn trong sơ đồ)', notInWorkspace: '{id} (không còn trong không gian làm việc)', notInHistory: '{hash} (không còn trong lịch sử)',
  step: 'Bước {n}', kindOf: 'Loại của bước {n}', new: 'Mới', moveUp: 'Đưa bước {n} lên', moveDown: 'Đưa bước {n} xuống', removeTitle: 'Xoá bước {n}?',
  removeBody: 'Người đã được giao lộ trình sẽ mất tiến độ ở bước này.', remove: 'Xoá', removeStep: 'Xoá bước {n}',
  chooseOtherComponent: 'Hãy chọn thành phần khác bên dưới, hoặc xoá bước này.', chooseOtherAdr: 'Hãy chọn quyết định thiết kế khác bên dưới, hoặc xoá bước này.',
  chooseOtherCommit: 'Hãy chọn commit khác bên dưới để cập nhật bước này.', checked: 'Tôi đã đối chiếu bước này với phiên bản hiện tại: đánh dấu là mới khi lưu', updateMap: 'Cập nhật bước này theo bản đồ hiện tại khi lưu',
  titleOf: 'Tiêu đề bước {n}', titlePlaceholder: 'Tiêu đề, ví dụ: Thanh toán được tách khỏi đơn hàng thế nào', notesOf: 'Ghi chú cho bước {n}', notesPlaceholder: 'Người học nên đọc hoặc xem gì, và vì sao điều đó quan trọng?',
  componentOf: 'Thành phần của bước {n}', chooseComponent: 'Chọn một thành phần', noComponents: 'Sơ đồ của không gian làm việc này chưa có thành phần nào',
  adrOf: 'Quyết định thiết kế của bước {n}', chooseAdr: 'Chọn một quyết định thiết kế', noAdrs: 'Không gian làm việc này chưa có quyết định thiết kế nào',
  commitOf: 'Commit của bước {n}', chooseCommit: 'Chọn một commit', noCommits: 'Không gian làm việc này chưa có commit nào đã mining',
  questionOf: 'Câu hỏi của bước {n}', question: 'Câu hỏi', answers: 'Đáp án: chọn đáp án đúng', answerRight: 'Đáp án {i} của bước {n} là đáp án đúng', answerOf: 'Đáp án {i} của bước {n}', answer: 'Đáp án {i}',
  removeAnswer: 'Xoá đáp án {i} của bước {n}', addAnswer: 'Thêm đáp án', explanationOf: 'Giải thích của bước {n}', explanation: 'Vì sao đáp án đó đúng (hiện sau khi người học trả lời đúng)',
  loadFailed: 'Không tải được lộ trình học này.', needsAttention: 'Một số trường cần sửa trước khi lưu.', created: 'Đã tạo lộ trình học.', saved: 'Đã lưu lộ trình học.',
  saveFailed: 'Không lưu được lộ trình học. Vui lòng thử lại.', loadLatestTitle: 'Tải phiên bản mới nhất?', loadLatestBody: 'Các thay đổi chưa lưu sẽ bị bỏ. Hãy sao chép những gì bạn muốn giữ trước khi tiếp tục.',
  discardLoad: 'Bỏ thay đổi và tải bản mới nhất', managePaths: 'Quản lý lộ trình', newTitle: 'Lộ trình học mới', editTitle: 'Sửa lộ trình học',
  description: 'Các bước giải thích thành phần, commit và quyết định thiết kế của không gian làm việc này, và kiểm tra mức hiểu bằng câu hỏi.', onlyMaintainers: 'Chỉ chủ sở hữu và quản lý dự án mới viết được lộ trình học của không gian làm việc.', retry: 'Thử lại',
  conflictTitle: 'Chưa lưu: người khác đã sửa lộ trình này', conflictKept: '{conflict} Thay đổi của bạn vẫn được giữ ở đây nhưng chưa được lưu.', loadLatest: 'Tải phiên bản mới nhất', about: 'Về lộ trình này',
  title: 'Tiêu đề', titleExample: 'Ví dụ: Tuần 1, lõi thanh toán', descriptionLabel: 'Mô tả', descriptionPlaceholder: 'Lộ trình dành cho ai, và họ sẽ biết gì sau đó?',
  whoSees: 'Ai thấy được', draftOnly: 'Bản nháp: chỉ bạn', publishedGiven: 'Đã xuất bản: người được giao', steps: 'Các bước', stepsOf: '{n} / {max}', addStep: 'Thêm bước',
  makeDraft: 'Tạo bản nháp từ mã nguồn', makeDraftTip: 'Viết các bước từ mã nguồn và lịch sử Git, theo thứ tự đọc, kèm các quyết định đã chấp nhận. Không dùng AI và chưa lưu gì cho tới khi bạn lưu.',
  replaceTitle: 'Thay {n} bước hiện có bằng bản nháp?', replaceText: 'Các bước hiện có sẽ bị thay; tiêu đề và mô tả được giữ nguyên. Bạn vẫn có thể rời trang mà không lưu.', replace: 'Thay', cancel: 'Hủy',
  draftMade: 'Đã tạo {n} bước từ snapshot {version}. Hãy đọc lại, thêm giải thích và câu hỏi của bạn rồi mới xuất bản.',
  draftSkipped: 'Bỏ qua vì không có tệp nào dưới đường dẫn của chúng: {list}.', draftUnmapped: '{count} tệp của snapshot không nằm dưới đường dẫn của thành phần nào.',
  draftDropped: 'Còn {count} bước nữa vượt quá giới hạn số bước.', draftNoHistory: 'Thiếu mức độ thay đổi: máy chủ không còn bản clone (hãy quét lại repository).',
  draftNeedsDiagram: 'Workspace này chưa có kiến trúc để soạn: hãy phân tích repository, hoặc gán thư mục cho các thành phần của sơ đồ đã vẽ.',
  basisDiagram: 'Dựa trên sơ đồ thành phần đã vẽ của workspace {workspace}.', basisMined: 'Dựa trên kiến trúc đã mining của workspace {workspace} ở commit {commit}: {count} thành phần. Các bước thành phần, bản nháp và câu hỏi do AI gợi ý đều xoay quanh những thành phần này.', basisNone: 'Workspace {workspace} chưa có kiến trúc: hãy phân tích repository (hoặc vẽ sơ đồ thành phần) trước khi soạn từ mã nguồn hay bằng AI.', draftFailed: 'Không tạo được bản nháp.',
  makeTour: 'Tour từ sơ đồ', makeTourTip: 'Thêm các bước tour C4 soạn từ sơ đồ của snapshot này: toàn cảnh hệ thống, đường nối bận nhất, container chính, các thành phần nối nhiều nhất và một API đi tới dữ liệu. Không dùng AI và chưa lưu gì cho đến khi bạn lưu.',
  tourMade: 'Đã thêm {n} bước tour ở đầu lộ trình, từ commit {commit}. Mỗi bước mở sơ đồ đúng chỗ; hãy thêm giải thích của bạn nếu cần.', tourNone: 'Sơ đồ của workspace này chưa sẵn sàng: hãy phân tích repository trước.', tourFull: 'Chỉ {n} bước tour vừa giới hạn {max} bước.',
  noSteps: 'Chưa có bước nào. Hãy thêm một thành phần, commit, quyết định thiết kế hoặc câu hỏi để bắt đầu.', notSaved: 'Chưa lưu.', revision: 'Phiên bản {n}', unsaved: ' · có thay đổi chưa lưu', savedTag: ' · đã lưu',
  discard: 'Bỏ thay đổi', create: 'Tạo lộ trình', save: 'Lưu',
  autoAssign: 'Giao cho mọi người mới tham gia', autoAssignHint: 'Người tham gia không gian làm việc này tự động nhận lộ trình. Người đã ở đây thì không: hãy giao cho họ trong mục Người học.', autoAssignDraft: 'Có hiệu lực khi lộ trình được xuất bản.',
  scoring: 'Câu hỏi kiểm tra', passMark: 'Điểm đạt (%)', noPassMark: 'Không có điểm đạt', maxTries: 'Số lần trả lời mỗi câu', anyTries: 'Không giới hạn',
  reveal: 'Hiện đáp án đúng', revealAfterCorrect: 'Khi đã trả lời đúng', revealAfterFinal: 'Khi câu hỏi đã xong (đúng, hoặc hết lượt)', revealNever: 'Không bao giờ, với người học',
  scoringTip: 'Giới hạn số lần trả lời để người học không thử lần lượt từng đáp án tới khi đúng.',
  aiDraft: 'Viết bằng AI', aiDraftTip: 'Cùng bản nháp đó, thêm lời giải thích và một câu hỏi kiểm tra cho mỗi thành phần, do model AI mà tổ chức cho phép viết. Chỉ gửi tên, đường dẫn tệp và số liệu, không gửi mã nguồn. Tốn AI credit; chưa lưu gì cho tới khi bạn lưu.',
  aiReplaceTitle: 'Thay {n} bước hiện có bằng bản nháp do AI viết?', aiMade: 'AI ({model}) đã viết {facts} câu FACT, {inferences} câu INFERENCE, {unknowns} câu UNKNOWN và {questions} câu hỏi.',
  aiLegend: 'FACT: lấy từ dữ kiện của mã nguồn. INFERENCE: suy luận, cần kiểm tra. UNKNOWN: dữ kiện không nói tới, hãy hỏi nhóm. Sửa hoặc xoá từng câu trước khi xuất bản.',
  aiDropped: 'Đã loại {count} câu hoặc câu hỏi vì nhắc tới tệp, commit hay thành phần mà không gian làm việc này không có:',
  aiNoAnswer: 'Mô hình không đưa ra câu trả lời dùng được. Hãy thử lại hoặc chọn mô hình khác.', aiFailed: 'AI không viết được bản nháp.', aiExternal: 'Model này chạy ngoài mạng của tổ chức bạn.',
  inferences: '{count} câu là INFERENCE hoặc UNKNOWN', publishedVersion: ' · người học nhận {version}',
});

const LABEL_COLOR = { FACT: 'green', INFERENCE: 'gold', UNKNOWN: 'default' } as const;

/** J2: how many lines of a step's notes are an AI's guesses, so the mentor sees at once which steps need checking. */
function guessCount(body: string): number {
  return body.split('\n').filter(line => { const label = sentenceLabel(line); return label === 'INFERENCE' || label === 'UNKNOWN'; }).length;
}
const tx = (key: Parameters<typeof translate<typeof MSG.en>>[1], params?: Params) => translate(MSG, key, params);

const NONE: FieldProblems = { path: {}, steps: {} };
const fieldError = (problem: string | undefined) => (problem ? <p role="alert" className="mt-1 text-xs text-[var(--at-danger)]">{problem}</p> : null);

type StepEditorProps = {
  projectId: string;
  index: number; count: number; step: DraftStep; problems: Record<string, string>; assessment?: StepAssessment;
  refs: WorkspaceRefs | null; commits: CommitChoice[];
  onChange: (change: Partial<DraftStep>) => void; onMove: (to: number) => void; onRemove: () => void;
};

/** One step of the path: what it points at, what the mentor says about it, and (for questions) the answers. */
function StepEditor({ projectId, index, count, step, problems, assessment, refs, commits, onChange, onMove, onRemove }: StepEditorProps) {
  const n = index + 1;
  const note = assessmentNote(assessment);
  const q = step.question;
  const setQuestion = (change: Partial<typeof q>) => onChange({ question: { ...q, ...change } });

  const components = refs?.components ?? [];
  const decisions = refs?.decisions ?? [];
  const componentOptions = [
    ...components.map(c => ({ value: c.id, label: `${c.name} (${c.kind})` })),
    ...(step.componentId && !components.some(c => c.id === step.componentId) ? [{ value: step.componentId, label: tx('notInDiagram', { id: step.componentId }) }] : []),
  ];
  const decisionOptions = [
    ...decisions.map(d => ({ value: d.id, label: `ADR-${String(d.number).padStart(3, '0')} · ${d.title} (${d.status})` })),
    ...(step.adrId && !decisions.some(d => d.id === step.adrId) ? [{ value: step.adrId, label: tx('notInWorkspace', { id: step.adrId }) }] : []),
  ];
  const commitOptions = [
    ...commits.map(c => ({ value: c.hash, label: `${c.hash.slice(0, 7)} · ${c.title}` })),
    ...(step.commit && !commits.some(c => c.hash === step.commit) ? [{ value: step.commit, label: tx('notInHistory', { hash: step.commit.slice(0, 7) }) }] : []),
  ];

  return <section className={`${featurePanel} space-y-3`} aria-label={tx('step', { n })}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span className="font-mono text-sm text-[var(--at-muted)]">{n}.</span>
        {step.id
          ? <Tag>{kindLabel(step.kind)}</Tag>
          : <Select size="small" aria-label={tx('kindOf', { n })} value={step.kind} onChange={kind => onChange({ kind, ...(kind === 'material' && !step.material ? { material: blankMaterial() } : {}) })} options={STEP_KINDS.map(k => ({ value: k.kind, label: k.label }))} className="w-40" />}
        {!step.id && <Tag color="blue">{tx('new')}</Tag>}
        {guessCount(step.body) > 0 && <Tag color={LABEL_COLOR.INFERENCE}>{tx('inferences', { count: guessCount(step.body) })}</Tag>}
      </div>
      <div className="flex gap-1">
        <Button size="small" icon={<ArrowUp size={14} />} aria-label={tx('moveUp', { n })} disabled={index === 0} onClick={() => onMove(index - 1)} />
        <Button size="small" icon={<ArrowDown size={14} />} aria-label={tx('moveDown', { n })} disabled={index === count - 1} onClick={() => onMove(index + 1)} />
        <Popconfirm title={tx('removeTitle', { n })} description={step.id ? tx('removeBody') : undefined} okText={tx('remove')} okButtonProps={{ danger: true }} onConfirm={onRemove}>
          <Button size="small" danger icon={<Trash2 size={14} />} aria-label={tx('removeStep', { n })} />
        </Popconfirm>
      </div>
    </div>

    {note && <Alert type={note.level} showIcon title={note.text}
      description={refGone(assessment)
        ? tx(step.kind === 'component' ? 'chooseOtherComponent' : 'chooseOtherAdr')
        : step.kind === 'commit' && note.level === 'error' ? tx('chooseOtherCommit') : (
          <Checkbox checked={step.repin} onChange={e => onChange({ repin: e.target.checked })}>
            {step.kind === 'component' || step.kind === 'adr' ? tx('checked') : tx('updateMap')}
          </Checkbox>)} />}

    <div>
      <Input aria-label={tx('titleOf', { n })} placeholder={tx('titlePlaceholder')} maxLength={120} value={step.title} status={problems.title ? 'error' : undefined} onChange={e => onChange({ title: e.target.value })} />
      {fieldError(problems.title)}
    </div>
    <div>
      <Input.TextArea aria-label={tx('notesOf', { n })} placeholder={tx('notesPlaceholder')} rows={3} maxLength={4000} value={step.body} onChange={e => onChange({ body: e.target.value })} />
      {fieldError(problems.body)}
    </div>

    {step.kind === 'component' && <div>
      <Select showSearch optionFilterProp="label" className="w-full" aria-label={tx('componentOf', { n })} placeholder={components.length ? tx('chooseComponent') : tx('noComponents')}
        value={step.componentId || undefined} onChange={componentId => onChange({ componentId })} options={componentOptions} status={problems.componentId ? 'error' : undefined} />
      {fieldError(problems.componentId)}
    </div>}
    {step.kind === 'adr' && <div>
      <Select showSearch optionFilterProp="label" className="w-full" aria-label={tx('adrOf', { n })} placeholder={decisions.length ? tx('chooseAdr') : tx('noAdrs')}
        value={step.adrId || undefined} onChange={adrId => onChange({ adrId })} options={decisionOptions} status={problems.adrId ? 'error' : undefined} />
      {fieldError(problems.adrId)}
    </div>}
    {step.kind === 'commit' && <div>
      <Select showSearch optionFilterProp="label" className="w-full" aria-label={tx('commitOf', { n })} placeholder={commits.length ? tx('chooseCommit') : tx('noCommits')}
        value={step.commit || undefined} onChange={commit => onChange({ commit })} options={commitOptions} status={problems.commit ? 'error' : undefined} />
      {fieldError(problems.commit)}
    </div>}

    {step.kind === 'material' && <MaterialEditor projectId={projectId} value={step.material ?? blankMaterial()} onChange={material => onChange({ material })}
      error={Object.entries(problems).find(([key]) => key.startsWith('material'))?.[1]} />}

    {step.kind === 'question' && <div className="space-y-3">
      <div>
        <Input.TextArea aria-label={tx('questionOf', { n })} placeholder={tx('question')} rows={2} maxLength={500} value={q.prompt} status={problems['question.prompt'] ? 'error' : undefined} onChange={e => setQuestion({ prompt: e.target.value })} />
        {fieldError(problems['question.prompt'])}
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs text-[var(--at-muted)]">{tx('answers')}</legend>
        <Radio.Group value={q.correctIndex} onChange={e => setQuestion({ correctIndex: e.target.value as number })} className="flex w-full flex-col gap-2">
          {q.options.map((option, i) => (
            <div key={i} className="flex items-center gap-2">
              <Radio value={i} aria-label={tx('answerRight', { i: i + 1, n })} />
              <Input aria-label={tx('answerOf', { i: i + 1, n })} placeholder={tx('answer', { i: i + 1 })} maxLength={200} value={option} onChange={e => setQuestion({ options: q.options.map((o, j) => (j === i ? e.target.value : o)) })} />
              <Button size="small" icon={<Trash2 size={14} />} aria-label={tx('removeAnswer', { i: i + 1, n })} disabled={q.options.length <= 2} onClick={() => onChange({ question: removeOption(q, i) })} />
            </div>
          ))}
        </Radio.Group>
        {fieldError(Object.entries(problems).find(([key]) => key.startsWith('question.options'))?.[1] ?? problems['question.correctIndex'])}
        <Button size="small" icon={<Plus size={14} />} disabled={q.options.length >= 6} onClick={() => onChange({ question: addOption(q) })}>{tx('addAnswer')}</Button>
      </fieldset>
      <Input.TextArea aria-label={tx('explanationOf', { n })} placeholder={tx('explanation')} rows={2} maxLength={1000} value={q.explanation} onChange={e => setQuestion({ explanation: e.target.value })} />
    </div>}
  </section>;
}

/** Writing or editing one learning path of a workspace: its steps, what each points at, and whether people can see it yet. */
export default function PathEditor() {
  const { projectId = '', pathId } = useParams();
  const isNew = !pathId;
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const m = useMessages(MSG);
  const keys = useRef(0);
  const nextKey = useCallback(() => `step-${++keys.current}`, []);

  const [draft, setDraft] = useState<PathDraft | null>(isNew ? newDraft() : null);
  const [savedAs, setSavedAs] = useState<string>(() => JSON.stringify(payloadFromDraft(newDraft())));
  const [serverPath, setServerPath] = useState<MentorPath | null>(null);
  const [refs, setRefs] = useState<WorkspaceRefs | null>(null);
  const [commits, setCommits] = useState<CommitChoice[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [problems, setProblems] = useState<FieldProblems>(NONE);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const adopt = useCallback((path: MentorPath) => {
    const loaded = draftFromPath(path, () => nextKey());
    setServerPath(path);
    setDraft(loaded);
    setSavedAs(JSON.stringify(payloadFromDraft(loaded)));
    setConflict(null);
    setProblems(NONE);
  }, [nextKey]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      pathId ? getPath(projectId, pathId, controller.signal) : Promise.resolve(null),
      getWorkspaceRefs(projectId, controller.signal),
      getCommitChoices(projectId, controller.signal).catch(() => [] as CommitChoice[]),
    ]).then(([path, workspace, commitList]) => {
      setRefs(workspace);
      setCommits(commitList);
      if (path) adopt(path);
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : tx('loadFailed'));
    });
    return () => controller.abort();
  }, [projectId, pathId, attempt, adopt]);

  const dirty = !!draft && JSON.stringify(payloadFromDraft(draft)) !== savedAs;
  useUnsavedChanges(dirty);

  // After creating, leave for the saved path's own page once the draft counts as saved (so the unsaved-changes guard stays quiet).
  useEffect(() => { if (createdId) navigate(`/learning/manage/${encodeURIComponent(projectId)}/${encodeURIComponent(createdId)}`, { replace: true }); }, [createdId, navigate, projectId]);

  const change = (patch: Partial<PathDraft>) => setDraft(d => d && { ...d, ...patch });
  const changeStep = (index: number, patch: Partial<DraftStep>) => setDraft(d => d && { ...d, steps: d.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const addStep = (kind: DraftStep['kind']) => setDraft(d => d && { ...d, steps: [...d.steps, newStep(kind, nextKey())] });

  // A first draft from the code (no AI): it fills the editor only; saving stays the mentor's own step.
  const [drafting, setDrafting] = useState(false);
  const [drafted, setDrafted] = useState<ServerPathDraft | null>(null);
  async function makeDraft() {
    setDrafting(true);
    try {
      const made = await getPathDraft(projectId, m.language === 'vi' ? 'vi' : 'en');
      setDraft(d => d && applyPathDraft(d, made, nextKey));
      setDrafted(made);
      setProblems(NONE);
    } catch (cause) {
      message.error(cause instanceof ApiError && cause.status === 409 ? m('draftNeedsDiagram') : cause instanceof Error && cause.message ? cause.message : m('draftFailed'));
    } finally {
      setDrafting(false);
    }
  }

  // A first C4 tour from the diagrams (no AI): its steps go first, the mentor's own steps stay after them.
  const [touring, setTouring] = useState(false);
  const [toured, setToured] = useState<{ n: number; commit: string; full: boolean } | null>(null);
  async function makeTour() {
    setTouring(true);
    try {
      const made = await autoTour(apiC4Source, projectId, m.language === 'vi' ? 'vi' : 'en', new AbortController().signal);
      if (!made.steps.length) { message.warning(m('tourNone')); return; }
      // The count is known before the update runs (an updater may run later), so it is taken from the steps shown now.
      const room = Math.max(0, MAX_STEPS - (draft?.steps.length ?? 0));
      const steps: DraftStep[] = made.steps.slice(0, room).map(s => ({ ...newStep('tour', nextKey()), title: s.title, body: s.body, tour: s.tour }));
      setDraft(d => d && { ...d, steps: [...steps, ...d.steps].slice(0, MAX_STEPS) });
      setToured({ n: steps.length, commit: made.commit, full: steps.length < made.steps.length });
      setProblems(NONE);
    } catch {
      message.error(m('tourNone'));
    } finally {
      setTouring(false);
    }
  }

  // J2: the same draft written by an AI, every sentence labelled; still only the mentor saves it.
  const [writing, setWriting] = useState(false);
  async function makeAiDraft() {
    setWriting(true);
    try {
      const made = await getAiPathDraft(projectId, m.language === 'vi' ? 'vi' : 'en');
      setDraft(d => d && applyPathDraft(d, made, nextKey));
      setDrafted(made);
      setProblems(NONE);
    } catch (cause) {
      message.error(cause instanceof ApiError && cause.status === 409 && /path prefix|mined architecture/.test(cause.message) ? m('draftNeedsDiagram') : cause instanceof ApiError && /no usable answer/.test(cause.raw ?? cause.message) ? m('aiNoAnswer') : cause instanceof Error && cause.message ? cause.message : m('aiFailed'));
    } finally {
      setWriting(false);
    }
  }

  // Which workspace and which architecture this path is written against; a fresh draft says what it was made from.
  const basis: ArchitectureBasis | undefined = drafted?.architecture ?? refs?.architecture;
  const basisText = (b: ArchitectureBasis, count: number) => {
    const workspace = b.workspace.name;
    if (b.source === 'mined') return m('basisMined', { workspace, commit: b.snapshot?.hash ?? '?', count });
    return b.source === 'diagram' ? m('basisDiagram', { workspace }) : m('basisNone', { workspace });
  };

  const assessment: AssessmentSettings = draft?.assessment ?? DEFAULT_ASSESSMENT;
  const setAssessment = (patch: Partial<AssessmentSettings>) => change({ assessment: { ...assessment, ...patch } });

  async function save() {
    if (!draft) return;
    const local = problemsByStep(checkDraft(draft));
    if (Object.keys(local.path).length || Object.keys(local.steps).length) {
      setProblems(local);
      message.error(m('needsAttention'));
      return;
    }
    setProblems(NONE);
    setSaving(true);
    try {
      const body = payloadFromDraft(draft);
      if (isNew) {
        const created = await createPath(projectId, body);
        setSavedAs(JSON.stringify(body));
        message.success(m('created'));
        setCreatedId(created.id);
      } else {
        adopt(await savePath(projectId, pathId!, body));
        message.success(m('saved'));
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) setConflict(cause.message);
      else if (cause instanceof ApiError && cause.fields) { setProblems(problemsByStep(cause.fields)); message.error(cause.message); }
      else message.error(cause instanceof Error ? cause.message : m('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  function loadLatest() {
    const reload = () => { setConflict(null); setAttempt(a => a + 1); };
    if (!dirty) { reload(); return; }
    modal.confirm({ title: m('loadLatestTitle'), content: m('loadLatestBody'), okText: m('discardLoad'), okButtonProps: { danger: true }, onOk: reload });
  }

  const back = <Link to={`/learning?tab=manage&workspace=${encodeURIComponent(projectId)}`} className="inline-flex items-center gap-1 text-sm text-[var(--at-link)]"><ArrowLeft size={14} aria-hidden="true" />{m('managePaths')}</Link>;
  const title = isNew ? m('newTitle') : m('editTitle');
  const description = m('description');

  if (loadError) {
    return <FeaturePage title={title} description={description} demo={false} actions={back}>
      <Alert type="error" showIcon title={loadError} description={m('onlyMaintainers')} action={<Button onClick={() => { setLoadError(null); setAttempt(a => a + 1); }}>{m('retry')}</Button>} />
    </FeaturePage>;
  }
  if (!draft) return <FeaturePage title={title} description={description} demo={false} actions={back}><Skeleton active paragraph={{ rows: 8 }} /></FeaturePage>;

  return <FeaturePage title={title} description={description} demo={false} actions={back}>
    {conflict && <Alert type="error" showIcon title={m('conflictTitle')} description={<div className="mt-1 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><span>{m('conflictKept', { conflict })}</span><Button size="small" danger onClick={loadLatest}>{m('loadLatest')}</Button></div>} />}

    <section className={`${featurePanel} space-y-4`} aria-label={m('about')}>
      <div>
        <label htmlFor="path-title" className="mb-1 block text-xs text-[var(--at-muted)]">{m('title')}</label>
        <Input id="path-title" placeholder={m('titleExample')} maxLength={120} value={draft.title} status={problems.path.title ? 'error' : undefined} onChange={e => change({ title: e.target.value })} />
        {fieldError(problems.path.title)}
      </div>
      <div>
        <label htmlFor="path-description" className="mb-1 block text-xs text-[var(--at-muted)]">{m('descriptionLabel')}</label>
        <Input.TextArea id="path-description" placeholder={m('descriptionPlaceholder')} rows={3} maxLength={2000} value={draft.description} onChange={e => change({ description: e.target.value })} />
        {fieldError(problems.path.description)}
      </div>
      <div>
        <p className="mb-1 text-xs text-[var(--at-muted)]">{m('whoSees')}</p>
        <div className="max-w-full overflow-x-auto"><Segmented value={draft.status} onChange={v => change({ status: v as PathDraft['status'] })} options={[{ value: 'draft', label: m('draftOnly') }, { value: 'published', label: m('publishedGiven') }]} /></div>
        {fieldError(problems.path.status)}
      </div>
      <div>
        <Checkbox checked={!!draft.autoAssign} onChange={e => change({ autoAssign: e.target.checked })}>{m('autoAssign')}</Checkbox>
        <p className="mt-1 text-xs text-[var(--at-muted)]">{m('autoAssignHint')}{draft.autoAssign && draft.status === 'draft' ? ` ${m('autoAssignDraft')}` : ''}</p>
        {fieldError(problems.path.autoAssign)}
      </div>
      <fieldset className="space-y-2" aria-label={m('scoring')}>
        <legend className="mb-1 text-xs text-[var(--at-muted)]">{m('scoring')}</legend>
        <p className="text-xs text-[var(--at-muted)]">{m('scoringTip')}</p>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs text-[var(--at-muted)]">{m('passMark')}
            <InputNumber min={0} max={100} precision={0} placeholder={m('noPassMark')} value={assessment.passingScore ?? undefined} aria-label={m('passMark')}
              onChange={v => setAssessment({ passingScore: typeof v === 'number' ? v : null })} className="w-40" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-[var(--at-muted)]">{m('maxTries')}
            <InputNumber min={1} max={10} precision={0} placeholder={m('anyTries')} value={assessment.maxAttempts ?? undefined} aria-label={m('maxTries')}
              onChange={v => setAssessment({ maxAttempts: typeof v === 'number' ? v : null })} className="w-40" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-[var(--at-muted)]">{m('reveal')}
            <Select<RevealAnswers> value={assessment.revealAnswers} aria-label={m('reveal')} className="w-72" onChange={revealAnswers => setAssessment({ revealAnswers })}
              options={[{ value: 'after_correct', label: m('revealAfterCorrect') }, { value: 'after_final', label: m('revealAfterFinal') }, { value: 'never', label: m('revealNever') }]} />
          </label>
        </div>
        {fieldError(Object.entries(problems.path).find(([key]) => key.startsWith('assessment'))?.[1])}
      </fieldset>
    </section>

    {basis && <Alert type={basis.source === 'none' ? 'warning' : 'info'} showIcon icon={<Network size={16} aria-hidden="true" />} title={basisText(basis, refs?.components.length ?? 0)} />}

    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-lg font-semibold">{m('steps')} <span className="text-sm font-normal text-[var(--at-muted)]">{m('stepsOf', { n: draft.steps.length, max: MAX_STEPS })}</span></h3>
      <div className="flex flex-wrap gap-2" role="group" aria-label={m('addStep')}>
        {draft.steps.length
          ? <Popconfirm title={m('replaceTitle', { n: draft.steps.length })} description={<span className="block max-w-xs">{m('replaceText')}</span>} okText={m('replace')} cancelText={m('cancel')} onConfirm={() => void makeDraft()}>
              <Button icon={<ListOrdered size={14} />} title={m('makeDraftTip')} loading={drafting} disabled={writing}>{m('makeDraft')}</Button>
            </Popconfirm>
          : <Button type="primary" icon={<ListOrdered size={14} />} title={m('makeDraftTip')} loading={drafting} disabled={writing} onClick={() => void makeDraft()}>{m('makeDraft')}</Button>}
        <Button icon={<MapIcon size={14} />} title={m('makeTourTip')} loading={touring} disabled={draft.steps.length >= MAX_STEPS || writing} onClick={() => void makeTour()}>{m('makeTour')}</Button>
        {draft.steps.length
          ? <Popconfirm title={m('aiReplaceTitle', { n: draft.steps.length })} description={<span className="block max-w-xs">{m('replaceText')}</span>} okText={m('replace')} cancelText={m('cancel')} onConfirm={() => void makeAiDraft()}>
              <Button icon={<PenLine size={14} />} title={m('aiDraftTip')} loading={writing} disabled={drafting}>{m('aiDraft')}</Button>
            </Popconfirm>
          : <Button icon={<PenLine size={14} />} title={m('aiDraftTip')} loading={writing} disabled={drafting} onClick={() => void makeAiDraft()}>{m('aiDraft')}</Button>}
        {STEP_KINDS.map(k => <Button key={k.kind} icon={<Plus size={14} />} title={k.hint} disabled={draft.steps.length >= MAX_STEPS} onClick={() => addStep(k.kind)}>{k.label}</Button>)}
      </div>
    </div>
    {fieldError(problems.path.steps)}
    {drafted && <Alert type="info" showIcon closable onClose={() => setDrafted(null)} title={m('draftMade', { n: drafted.steps.length, version: drafted.snapshot.version })} description={[
      drafted.skippedComponents.length ? m('draftSkipped', { list: drafted.skippedComponents.join(', ') }) : null,
      drafted.unmappedFiles ? m('draftUnmapped', { count: drafted.unmappedFiles }) : null,
      drafted.droppedSteps ? m('draftDropped', { count: drafted.droppedSteps }) : null,
      drafted.hotspotsUnavailable ? m('draftNoHistory') : null,
    ].filter(Boolean).map(line => <p key={line}>{line}</p>)} />}
    {drafted?.ai && <Alert type="warning" showIcon title={m('aiMade', { model: drafted.ai.model, facts: drafted.ai.labels.FACT, inferences: drafted.ai.labels.INFERENCE, unknowns: drafted.ai.labels.UNKNOWN, questions: drafted.ai.questions })}
      description={<div className="space-y-1">
        <p className="flex flex-wrap gap-1">{(['FACT', 'INFERENCE', 'UNKNOWN'] as const).map(label => <Tag key={label} color={LABEL_COLOR[label]}>{label}</Tag>)}</p>
        <p>{m('aiLegend')}</p>
        {drafted.ai.external && <p>{m('aiExternal')}</p>}
        {drafted.ai.dropped.length > 0 && <>
          <p>{m('aiDropped', { count: drafted.ai.dropped.length })}</p>
          <ul className="list-disc pl-5 text-xs">{drafted.ai.dropped.slice(0, 10).map((d, i) => <li key={i}>{d.reason}{d.text ? ` "${d.text}"` : ''}</li>)}</ul>
        </>}
      </div>} />}

    {toured && <Alert type="info" showIcon closable onClose={() => setToured(null)} title={m('tourMade', { n: toured.n, commit: toured.commit })}
      description={toured.full ? m('tourFull', { n: toured.n, max: MAX_STEPS }) : undefined} />}
    {!draft.steps.length && <div className={`${featurePanel} text-sm text-[var(--at-muted)]`}>{m('noSteps')}</div>}
    {draft.steps.map((step, i) => (
      <div key={step.key}>
        <StepEditor projectId={projectId} index={i} count={draft.steps.length} step={step} problems={problems.steps[i] ?? {}} assessment={serverPath?.steps.find(s => s.id === step.id)?.assessment}
          refs={refs} commits={commits} onChange={patch => changeStep(i, patch)} onMove={to => setDraft(d => d && { ...d, steps: moveStep(d.steps, i, to) })}
          onRemove={() => setDraft(d => d && { ...d, steps: d.steps.filter((_, j) => j !== i) })} />
        {step.kind==='tour' && <TourEditor project={projectId} refs={refs} step={step} vi={m.language==='vi'} error={problems.steps[i]?.tour} change={patch=>changeStep(i,patch)}/>}
      </div>
    ))}

    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border border-[var(--at-line)] bg-[var(--at-panel-2)] p-3">
      <p className="text-xs text-[var(--at-muted)]">{isNew ? m('notSaved') : `${m('revision', { n: serverPath?.revision ?? '' })}${serverPath?.publishedVersion ? m('publishedVersion', { version: versionLabel(serverPath.publishedVersion) }) : ''}${dirty ? m('unsaved') : m('savedTag')}`}</p>
      <div className="flex gap-2">
        {!isNew && <Button disabled={!dirty || saving} onClick={() => serverPath && adopt(serverPath)}>{m('discard')}</Button>}
        <Button type="primary" loading={saving} disabled={!isNew && !dirty} onClick={() => void save()}>{isNew ? m('create') : m('save')}</Button>
      </div>
    </div>
  </FeaturePage>;
}
