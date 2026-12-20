import { Fragment } from 'react';
import { Tag } from 'antd';
import { Link } from 'react-router-dom';
import type { ArchitectureView } from '@/features/architecture/types';
import type { Scene } from '@/features/architecture/scene';
import { ROLE_LABEL } from '@/features/architecture/scene';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { Highlight } from '@/features/architecture/highlight';
import SourcePath, { MiddleText } from './SourcePath';
import { impactNote, commitsTouchingComponent, componentDelta, deltaText, evidenceLink, evidenceScopeText, shortDate, shortHash } from '@/features/evidence-bridge';
import type { CommitImpactsState } from '@/features/useCommitImpacts';
import { translateOr } from '@/i18n';
import { defineMessages, useMessages } from '@/i18n/define';
import { MessageCircleQuestionMark } from 'lucide-react';
import { useAskAi } from '@/features/ask-ai-context';
import { componentFocus, dependencyFocus, fileFocus } from '@/features/ask-ai';
import type { AskFocus } from '@/features/ask-ai';

// The label tells how a component's ROLE was decided, never how well the component is proven: ArchTime's own grouping is always computed.
const MSG = defineMessages({
  helpFACT: 'Set by hand, as in the samples. ArchTime does not give this label to components it computes.',
  helpINFERENCE: 'The role was decided from folder names that matched a known pattern, or by an AI model reading file paths. It is a best guess, not read from the code.',
  helpUNKNOWN: 'No role could be decided from the folder names or file paths.',
  helpFolder: 'FACT: this box is a folder of the repository, exactly as it is in the code. Its role is only a hint from the folder and file names.',
  folderDescription: '{count} files in the folder {folder}.', folderDescription_one: '1 file in the folder {folder}.',
  roleHint: '{role} (hint)',
  loadFailed: 'Could not load the commits ({message}).', tryAgain: 'Try again', looking: 'Looking through the recent commits…',
  notGrouped: 'This snapshot is not grouped into components yet, so commits cannot be matched to this one.',
  noChanges: 'No recorded changes to this component in the {n} most recent commits.', openEvidence: 'Open the evidence for commit {hash}', untitled: 'Untitled change',
  andMore: 'and {n} more among the recent commits', skipped: '{count} recent commits have no mined snapshot and could not be checked.', skipped_one: '1 recent commit has no mined snapshot and could not be checked.',
  impactNote: 'INFERENCE: computed by comparing mined snapshots.',
  changedIn: 'Changed in commits', routeDetails: 'Route details', routes: 'Routes', routesHint: 'Directed dependency paths, shortest first. The shortest is drawn in amber.',
  shortest: 'Shortest', alternative: 'Alternative {n}', hops: '{count} hops', hops_one: '1 hop',
  dependencyDetails: 'Dependency details', dependency: 'Dependency', backFile: '{count} file-level dependencies back this arrow.', backFile_one: '1 file-level dependency backs this arrow.',
  backClass: '{count} class-level dependencies back this arrow.', backClass_one: '1 class-level dependency backs this arrow.', evidence: 'Evidence',
  staticFile: 'Static import analysis, file level (the line is not recorded).', staticClass: 'Static import analysis (the line is not recorded).',
  componentDetails: 'Component details', component: 'Component', showFiles: 'SHOW {count} FILES', showFiles_one: 'SHOW 1 FILE', showClasses: 'SHOW {count} CLASSES', showClasses_one: 'SHOW 1 CLASS',
  dependsOn: 'Depends on ({n})', usedBy: 'Used by ({n})', details: 'Details', outside: 'Outside component', file: 'File', class: 'Class', folder: 'Folder', openFolder: 'Show the files of this folder', openSource: 'Open the source at this commit',
  summary: 'Diagram summary', overview: 'Overview', files: 'Files', classes: 'Classes',
  innerFiles: '{n} files. Dashed boxes are components outside this one.', innerClasses: '{n} classes. Dashed boxes are components outside this one.', innerFolded: '{n} files, folded into {folders} folders: double-click a folder to open it. Dashed boxes are components outside this one.', innerFoldedClasses: '{n} classes, folded into {folders} folders: double-click a folder to open it. Dashed boxes are components outside this one.',
  counts: '{nodes} components · {edges} dependencies', read1: 'Each box is a component; an arrow A → B means A uses B.', read1Folder: 'Each box is a folder of the repository; an arrow A → B means files in A import files in B.', read2: 'Select a box to see its connections; double-click it (or Shift + Enter) to see inside.',
  howTo: 'How to read this',
  how1: 'Click a box to focus it; double-click (or Shift + Enter) to show what is inside.',
  how2: 'Rows are architectural tiers; arrows point from the dependent to what it uses.',
  how3: 'Dashed arrows point upward, against the tier order. Cards with the same label (L1, L2…) depend on each other in a loop; while a loop issue is shown, the arrows suggested for review are red.',
  how4: 'FACT / INFERENCE / UNKNOWN shows how a component\'s role was decided: folder names matched, or an AI model reading file paths. It does not say how well the component is proven.',
  how5: 'The grouping into components is computed from import dependencies, so it is an inference. The dependencies and the commits behind it are the facts.',
  how4Folder: 'In the folder view every box is a folder of the repository (FACT). The role on a box is only a hint from folder and file names.',
  how5Folder: 'The boxes are not computed: they are the repository\'s own folders. The arrows are counted from the file-level imports between them.',
  none: 'None', showDeps: 'Show {n} dependencies to {label}',
  askComponent: 'Ask AI about this component', askFile: 'Ask AI about this file', askDependency: 'Ask AI about this dependency',
}, {
  helpFACT: 'Được đặt thủ công, như trong các bản mẫu. ArchTime không gắn nhãn này cho thành phần do nó tự tính.',
  helpINFERENCE: 'Vai trò được suy ra từ tên thư mục khớp một mẫu đã biết, hoặc do mô hình AI đọc đường dẫn tệp. Đây là phỏng đoán tốt nhất, không đọc từ mã.',
  helpUNKNOWN: 'Không suy ra được vai trò từ tên thư mục hay đường dẫn tệp.',
  helpFolder: 'FACT: hộp này là một thư mục của repository, đúng như trong mã nguồn. Vai trò chỉ là gợi ý từ tên thư mục và tên tệp.',
  folderDescription: '{count} tệp trong thư mục {folder}.',
  roleHint: '{role} (gợi ý)',
  loadFailed: 'Không tải được các commit ({message}).', tryAgain: 'Thử lại', looking: 'Đang xem các commit gần đây…',
  notGrouped: 'Phiên bản này chưa được nhóm thành các thành phần, nên chưa đối chiếu commit với thành phần này được.',
  noChanges: 'Không có thay đổi nào được ghi nhận cho thành phần này trong {n} commit gần nhất.', openEvidence: 'Mở bằng chứng của commit {hash}', untitled: 'Thay đổi không có tiêu đề',
  andMore: 'và thêm {n} commit gần đây', skipped: '{count} commit gần đây chưa có phiên bản đã thu thập dữ liệu nên chưa kiểm tra được.',
  impactNote: 'INFERENCE: tính bằng cách so sánh các phiên bản đã thu thập dữ liệu.',
  changedIn: 'Thay đổi trong các commit', routeDetails: 'Chi tiết đường đi', routes: 'Đường đi', routesHint: 'Các đường phụ thuộc có hướng, ngắn nhất trước. Đường ngắn nhất được tô màu hổ phách.',
  shortest: 'Ngắn nhất', alternative: 'Phương án {n}', hops: '{count} bước',
  dependencyDetails: 'Chi tiết phụ thuộc', dependency: 'Phụ thuộc', backFile: '{count} phụ thuộc mức tệp tạo nên mũi tên này.',
  backClass: '{count} phụ thuộc mức lớp tạo nên mũi tên này.', evidence: 'Bằng chứng',
  staticFile: 'Phân tích import tĩnh, mức tệp (không ghi lại số dòng).', staticClass: 'Phân tích import tĩnh (không ghi lại số dòng).',
  componentDetails: 'Chi tiết thành phần', component: 'Thành phần', showFiles: 'HIỆN {count} TỆP', showClasses: 'HIỆN {count} LỚP',
  dependsOn: 'Phụ thuộc vào ({n})', usedBy: 'Được dùng bởi ({n})', details: 'Chi tiết', outside: 'Thành phần bên ngoài', file: 'Tệp', class: 'Lớp', folder: 'Thư mục', openFolder: 'Xem các tệp của thư mục này', openSource: 'Mở mã nguồn tại commit này',
  summary: 'Tóm tắt sơ đồ', overview: 'Tổng quan', files: 'Tệp', classes: 'Lớp',
  innerFolded: '{n} tệp, đã gom thành {folders} thư mục: nhấp đúp một thư mục để mở. Các hộp viền đứt là thành phần bên ngoài thành phần này.', innerFoldedClasses: '{n} lớp, đã gom thành {folders} thư mục: nhấp đúp một thư mục để mở. Các hộp viền đứt là thành phần bên ngoài thành phần này.', innerFiles: '{n} tệp. Các hộp viền đứt là thành phần bên ngoài thành phần này.', innerClasses: '{n} lớp. Các hộp viền đứt là thành phần bên ngoài thành phần này.',
  counts: '{nodes} thành phần · {edges} phụ thuộc', read1: 'Mỗi khối là một thành phần; mũi tên A → B nghĩa là A dùng B.', read1Folder: 'Mỗi khối là một thư mục của repository; mũi tên A → B nghĩa là tệp trong A import tệp trong B.', read2: 'Chọn một khối để xem các kết nối của nó; nhấp đúp (hoặc Shift + Enter) để xem bên trong.',
  howTo: 'Cách đọc sơ đồ',
  how1: 'Bấm vào một hộp để tập trung vào nó; bấm đúp (hoặc Shift + Enter) để xem bên trong.',
  how2: 'Mỗi hàng là một tầng kiến trúc; mũi tên đi từ phần phụ thuộc tới phần được dùng.',
  how3: 'Mũi tên nét đứt đi ngược lên, trái thứ tự tầng. Các thẻ cùng nhãn (V1, V2…) phụ thuộc vòng lẫn nhau; khi đang xem một vấn đề vòng, mũi tên đề xuất xem xét có màu đỏ.',
  how4: 'FACT / INFERENCE / UNKNOWN cho biết vai trò của thành phần được quyết định thế nào: khớp tên thư mục, hay do mô hình AI đọc đường dẫn tệp. Nhãn này không nói thành phần được chứng minh tốt đến đâu.',
  how5: 'Việc nhóm thành các thành phần được tính từ phụ thuộc import, nên đó là suy luận. Các phụ thuộc và commit đứng sau mới là sự thật.',
  how4Folder: 'Ở chế độ theo thư mục, mỗi hộp là một thư mục của repository (FACT). Vai trò ghi trên hộp chỉ là gợi ý từ tên thư mục và tên tệp.',
  how5Folder: 'Các hộp không do ArchTime tính ra: đó chính là các thư mục của repository. Mũi tên được đếm từ các import mức tệp giữa chúng.',
  none: 'Không có', showDeps: 'Xem {n} phụ thuộc tới {label}',
  askComponent: 'Hỏi AI về thành phần này', askFile: 'Hỏi AI về tệp này', askDependency: 'Hỏi AI về phụ thuộc này',
});

/** Opens the workspace's Ask-AI dock on this element; nothing outside a workspace (samples), where there is no dock. */
function AskButton({ focus, label }: { focus: AskFocus | null; label: string }) {
  const askAi = useAskAi();
  if (!askAi || !focus) return null;
  return <button type="button" onClick={() => askAi.ask(focus)}
    className="flex h-8 w-full items-center justify-center gap-1.5 rounded border border-[var(--at-line)] text-xs text-[var(--at-link)] hover:border-[var(--at-accent)] hover:bg-[var(--at-hover)]">
    <MessageCircleQuestionMark size={13} aria-hidden="true" />{label}</button>;
}

const heading = 'at-label uppercase text-[var(--at-muted)] mb-2';
/** Recent commits shown for one component; the list asked from the server is longer. */
const COMMITS_SHOWN = 5;
const roleName = (role: keyof typeof ROLE_LABEL) => translateOr(`archRole.${role}`, ROLE_LABEL[role]);

/** The commits that changed the viewed snapshot's components; absent for samples, which belong to no workspace. */
export interface CommitSource { projectId: string; state: CommitImpactsState; onRetry: () => void }

/** A file-level view names things by their relative path, the class view by the last part of the dotted name. */
const evidenceName =(unit: ArchitectureView['unit'], id: string) => (unit === 'file' ? id : id.split('.').pop() ?? id);

/**
 * "Changed in commits" for one component: the recent commits whose change touched it, found by comparing mined snapshots
 * (so it is an inference, and says so). Loading, failure and "not grouped" never hide the rest of the inspector.
 */
export function ChangedInCommits({ projectId, componentId, state, onRetry }: { projectId: string; componentId: string } & Pick<CommitSource, 'state' | 'onRetry'>) {
  const m = useMessages(MSG);
  let body;
  if (state.status === 'error') {
    body = <p className="text-xs text-[var(--at-muted)]">{m('loadFailed', { message: state.message })} <button type="button" onClick={onRetry} className="text-[var(--at-link)] underline hover:text-[var(--at-link-hover)]">{m('tryAgain')}</button></p>;
  } else if (state.status !== 'done') {
    body = <p role="status" className="text-xs text-[var(--at-muted)]">{m('looking')}</p>;
  } else if (!state.impacts.grouped) {
    body = <p className="text-xs text-[var(--at-muted)]">{m('notGrouped')}</p>;
  } else {
    const all = commitsTouchingComponent(state.impacts, componentId);
    const shown = all.slice(0, COMMITS_SHOWN);
    body = <>
      {!shown.length && <p className="text-xs text-[var(--at-muted)]">{m('noChanges', { n: state.impacts.commits.length })}</p>}
      {shown.length > 0 && <ul className="space-y-1.5">{shown.map(c => {
        const delta = deltaText(componentDelta(c, componentId));
        return <li key={c.evidenceId || c.commit} className="border border-[var(--at-line)] p-2 text-xs">
          <div className="flex items-center gap-2">
            <Link to={evidenceLink(projectId, c.commit)} aria-label={m('openEvidence', { hash: shortHash(c.commit) })} className="shrink-0 border border-[var(--at-accent)]/50 px-1.5 font-mono text-[var(--at-link)] hover:bg-[var(--at-accent)]/10 hover:text-[var(--at-link-hover)]">{shortHash(c.commit)}</Link>
            <span className="min-w-0 truncate text-[var(--at-text)]" title={c.title}>{c.title || m('untitled')}</span>
          </div>
          <div className="mt-0.5 text-[var(--at-muted)]">{[shortDate(c.date), delta].filter(Boolean).join(' · ')}</div>
          {evidenceScopeText(c.scope, c.rangeCommits) && <div className="mt-0.5 font-semibold text-[var(--at-warn)]">{evidenceScopeText(c.scope, c.rangeCommits)}</div>}
        </li>;
      })}</ul>}
      {all.length > shown.length && <p className="mt-1 text-xs text-[var(--at-muted)]">{m('andMore', { n: all.length - shown.length })}</p>}
      {state.impacts.skipped > 0 && <p className="mt-1 text-xs text-[var(--at-muted)]">{m('skipped', { count: state.impacts.skipped })}</p>}
      <p className="mt-2 text-xs leading-snug text-[var(--at-muted)]">{m.language === 'en' ? impactNote() : m('impactNote')}</p>
    </>;
  }
  return <section aria-label={m('changedIn')}><h3 className={heading}>{m('changedIn')}</h3>{body}</section>;
}


export default function Inspector({ view, scene, drawn = scene, theme, selectedNode, selectedEdge, highlight, onSelectNode, onSelectEdge, onOpen, commits, sourceLink }: {
  view: ArchitectureView; scene: Scene;
  /** The scene as drawn, with folded rows as one box each: an arrow into a folded row is found there. */
  drawn?: Scene;
  theme: DiagramTheme; selectedNode?: string; selectedEdge?: string; highlight: Highlight;
  onSelectNode: (id: string) => void; onSelectEdge: (id: string) => void; onOpen: (componentId: string) => void;
  commits?: CommitSource;
  /** The file at the shown commit on the Git host (navigation.ts sourceUrl), when the host is known. */
  sourceLink?: (path: string, line?: number) => string | null;
}) {
  const m = useMessages(MSG);
  const nameOf = (id: string) => (scene.nodes.find(n => n.id === id) ?? drawn.nodes.find(n => n.id === id))?.title ?? id;
  const edge = scene.edges.find(e => e.id === selectedEdge) ?? drawn.edges.find(e => e.id === selectedEdge);
  const component = scene.mode === 'components' ? view.components.find(c => c.id === selectedNode) : undefined;
  const classNode = scene.mode === 'classes' ? scene.nodes.find(n => n.id === selectedNode) : undefined;
  const fileUnit = view.unit === 'file';
  // Counted from the data, not from the boxes: above CLASS_NODE_LIMIT the files are drawn as folders (DENSE-09).
  const innerCount = {
    files: scene.componentId ? view.classes.filter(c => c.componentId === scene.componentId).length : scene.nodes.filter(n => n.kind === 'class').length,
    folders: scene.nodes.filter(n => n.kind === 'folder').length,
  };
  // In the folder view a box is a folder of the repository (FACT); only its role is guessed from names.
  const folderView = view.generator === 'folder';

  if (highlight.routes.length) {
    return <aside aria-label={m('routeDetails')} className="space-y-4">
      <div><h3 className={heading}>{m('routes')}</h3><p className="text-xs text-[var(--at-muted)]">{m('routesHint')}</p></div>
      <ol className="space-y-2">{highlight.routes.map((r, i) => <li key={r.edges.join()} className="border border-[var(--at-line)] p-2 text-xs">
        <span className="text-[var(--at-muted)]">{i === 0 ? m('shortest') : m('alternative', { n: i })} · {m('hops', { count: r.edges.length })}</span>
        <div className="mt-1 leading-relaxed">{r.nodes.map((n, j) => <span key={n + j}>{j > 0 && <span className="text-[var(--at-muted)]"> → </span>}<button type="button" className="underline decoration-dotted" onClick={() => onSelectNode(n)}>{nameOf(n)}</button></span>)}</div>
      </li>)}</ol>
    </aside>;
  }
  if (edge) {
    return <aside aria-label={m('dependencyDetails')} className="space-y-4">
      <div><h3 className={heading}>{m('dependency')}</h3>
        <p className="text-sm font-semibold">{nameOf(edge.source)} <span className="text-[var(--at-muted)]">→</span> {nameOf(edge.target)}</p>
        <p className="text-xs text-[var(--at-muted)] mt-1">{m(fileUnit ? 'backFile' : 'backClass', { count: edge.weight })}</p></div>
      {scene.mode === 'components' && <AskButton focus={dependencyFocus(view, edge.source, edge.target)} label={m('askDependency')} />}
      <div className="flex flex-wrap gap-1">{Object.entries(edge.kinds).map(([k, n]) => <Tag key={k}>{k} × {n}</Tag>)}</div>
      <div><h3 className={heading}>{m('evidence')}</h3>
        <ul className="space-y-1.5 max-h-80 overflow-auto pr-1">{edge.evidence.map((ev, i) => <li key={i} className="text-xs border border-[var(--at-line)] p-2">
          <div className="font-mono break-all">{evidenceName(view.unit, ev.fromClass)} → {evidenceName(view.unit, ev.toClass)}</div>
          <div className="text-[var(--at-muted)] mt-0.5 flex min-w-0 gap-1">{ev.kind} · <SourcePath path={ev.path} line={ev.line} link={sourceLink} title={m('openSource')} /></div></li>)}</ul>
          {edge.evidence.some(ev => !ev.line) && <p className="mt-2 text-xs text-[var(--at-muted)]">{m(fileUnit ? 'staticFile' : 'staticClass')}</p>}</div>
    </aside>;
  }

  if (component) {
    const outgoing = view.edges.filter(e => e.source === component.id);
    const incoming = view.edges.filter(e => e.target === component.id);
    const members = view.classes.filter(c => c.componentId === component.id);
    return <aside aria-label={m('componentDetails')} className="space-y-4">
      <div>
        <h3 className={heading}>{m('component')}</h3>
        <p className="text-base font-semibold" style={{ color: theme.role[component.role] }}>{component.name}</p>
        <div className="flex flex-wrap items-center gap-2 mt-1"><Tag>{folderView ? m('roleHint', { role: roleName(component.role) }) : roleName(component.role)}</Tag><Tag color={component.label === 'FACT' ? 'green' : component.label === 'INFERENCE' ? 'gold' : 'default'}>{component.label}</Tag></div>
        <p className="text-xs text-[var(--at-muted)] mt-1">{folderView ? m('helpFolder') : m(`help${component.label}`)}</p>
        {/* A folder's description is written here from its file count, so it reads in the chosen language. */}
        <p className="text-sm mt-3 leading-relaxed [overflow-wrap:anywhere]">{folderView ? m('folderDescription', { count: component.memberIds.length, folder: component.name }) : component.description}</p>
      </div>
      <AskButton focus={componentFocus(view, component.id)} label={m('askComponent')} />
      <button type="button" onClick={() => onOpen(component.id)} className="w-full h-9 border border-[var(--at-accent)]/50 text-[var(--at-link)] text-xs font-bold hover:bg-[var(--at-accent)]/10">{m(fileUnit ? 'showFiles' : 'showClasses', { count: members.length })}</button>
      <List title={m('dependsOn', { n: outgoing.length })} items={outgoing.map(e => ({ id: e.target, label: nameOf(e.target), edge: e.id, weight: e.weight }))} onNode={onSelectNode} onEdge={onSelectEdge} />
      <List title={m('usedBy', { n: incoming.length })} items={incoming.map(e => ({ id: e.source, label: nameOf(e.source), edge: e.id, weight: e.weight }))} onNode={onSelectNode} onEdge={onSelectEdge} />
      {commits && <ChangedInCommits projectId={commits.projectId} componentId={component.id} state={commits.state} onRetry={commits.onRetry} />}
    </aside>;
  }

  if (classNode) {
    const cls = view.classes.find(c => c.id === classNode.id);
    const out = scene.edges.filter(e => e.source === classNode.id);
    const inn = scene.edges.filter(e => e.target === classNode.id);
    return <aside aria-label={m('details')} className="space-y-4">
      <div><h3 className={heading}>{classNode.kind === 'folder' ? m('folder') : classNode.kind === 'neighbour' ? m('outside') : fileUnit ? m('file') : m('class')}</h3><p className="text-base font-semibold">{classNode.title}</p>
        {cls && <p className="text-xs text-[var(--at-muted)] mt-1 flex min-w-0"><SourcePath path={cls.path} link={sourceLink} title={m('openSource')} /></p>}</div>
      {cls && <AskButton focus={fileFocus(cls.path)} label={m('askFile')} />}
      {classNode.id.startsWith('folder:') && <button type="button" onClick={() => onOpen(classNode.id)} className="w-full h-9 border border-[var(--at-accent)]/50 text-[var(--at-link)] text-xs font-bold hover:bg-[var(--at-accent)]/10">{m('openFolder')}</button>}
      <List title={m('dependsOn', { n: out.length })} items={out.map(e => ({ id: e.target, label: nameOf(e.target), edge: e.id, weight: e.weight }))} onNode={onSelectNode} onEdge={onSelectEdge} />
      <List title={m('usedBy', { n: inn.length })} items={inn.map(e => ({ id: e.source, label: nameOf(e.source), edge: e.id, weight: e.weight }))} onNode={onSelectNode} onEdge={onSelectEdge} />
    </aside>;
  }

  return <aside aria-label={m('summary')} className="space-y-4">
    <div><h3 className={heading}>{scene.mode === 'components' ? m('overview') : fileUnit ? m('files') : m('classes')}</h3>
      <p className="text-sm leading-relaxed">{scene.mode === 'components'
        ? m('counts', { nodes: scene.nodes.length, edges: scene.edges.length })
        : <>{innerCount.folders ? m(fileUnit ? 'innerFolded' : 'innerFoldedClasses', { n: innerCount.files, folders: innerCount.folders }) : m(fileUnit ? 'innerFiles' : 'innerClasses', { n: innerCount.files })}</>}</p>
      {/* The two things a first-time reader needs, in the open (UX-07); the full list stays folded below. */}
      {scene.mode === 'components' && <ul className="mt-2 space-y-1 text-xs leading-relaxed text-[var(--at-text)]" aria-label={m('howTo')}>
        <li>{m(folderView ? 'read1Folder' : 'read1')}</li><li>{m('read2')}</li>
      </ul>}</div>
    <details className="group text-xs">
      <summary className="cursor-pointer select-none at-label uppercase text-[var(--at-muted)] hover:text-[var(--at-text-strong)]">{m('howTo')}</summary>
      <ul className="mt-2 space-y-1 leading-relaxed text-[var(--at-muted)]">
        {(['how1', 'how2', 'how3', folderView ? 'how4Folder' : 'how4', folderView ? 'how5Folder' : 'how5'] as const).map(key => <Fragment key={key}><li>{m(key)}</li></Fragment>)}
      </ul>
    </details>
  </aside>;
}

function List({ title, items, onNode, onEdge }: { title: string; items: { id: string; label: string; edge: string; weight: number }[]; onNode: (id: string) => void; onEdge: (id: string) => void }) {
  const m = useMessages(MSG);
  if (!items.length) return <div><h3 className={heading}>{title}</h3><p className="text-xs text-[var(--at-muted)]">{m('none')}</p></div>;
  return <div><h3 className={heading}>{title}</h3><ul className="space-y-1">{items.map(i => <li key={i.edge} className="flex items-center justify-between gap-2 text-xs">
    <button type="button" className="min-w-0 text-left hover:underline" onClick={() => onNode(i.id)}><MiddleText text={i.label} /></button>
    <button type="button" aria-label={m('showDeps', { n: i.weight, label: i.label })} className="font-mono text-[var(--at-muted)] border border-[var(--at-line)] px-1.5 hover:border-[var(--at-accent)]" onClick={() => onEdge(i.edge)}>{i.weight}</button></li>)}</ul></div>;
}
