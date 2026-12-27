import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Empty, Form, Input, Modal, Popconfirm, Segmented, Select, Spin, Tag, Tooltip } from 'antd';
import { CheckCircle2, Lock, LockOpen, Plus, Redo2, Save, Undo2 } from 'lucide-react';
import { WorkspacePage, StorageError, ConflictAlert } from './workspace';
import { panel, useWorkspace } from './workspace-store';
import type { Component, Dependency, Diagram, Rule } from './workspace-store';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { downloadText } from '@/features/download';
import { MAP_KIND, canonicalStatus, canonicalSummary } from '@/features/canonical-map';
import { checkPathPrefixes, folderSuggestions, prefixOverlap, sameConfirmedContent } from '@/features/path-prefixes';
import { BOX, COMPONENT_KINDS, MAX_COORDINATE, diagramPositions, parseDiagramImport, type DiagramContent, type ImportError, type TemplateKey } from '@/features/component-diagram';
import {
  DETAIL_BOXES, allowArrow, arrowKey, clearArrow, codeDiagram, coverage, fetchCode, forbidArrow, forbiddenAhead, giveFolders, layered, matchTemplates, mergeComponents, nameNewRules, reverseArrow, reviewArrows, startFromCode,
  type Code, type Decided, type Detail, type LooseFolder, type ReviewedArrow,
} from '@/features/diagram-setup';
import { noHistory, record, redo, undo, type History } from '@/features/diagram-history';
import { ArrowReview } from './diagram/ArrowReview';
import { ConfirmSummary } from './diagram/ConfirmSummary';
import { DiagramCanvas, type Editing, type MenuTarget, type Point } from './diagram/DiagramCanvas';
import { FolderTray } from './diagram/FolderTray';
import { SelectedComponent } from './diagram/SelectedComponent';
import { StartCards } from './diagram/StartCards';
import { arrowMenu, boxMenu, canvasMenu } from './diagram/menus';
import { SETUP } from './diagram/messages';
import { formatDateTime } from '@/i18n/format';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  needOne: 'Add at least one component before confirming.', confirmed: 'Component diagram confirmed.', draftSaved: 'Diagram draft saved.', unlocked: 'Diagram unlocked: it is a draft again.',
  export: 'Export saved diagram', discardTitle: 'Discard unsaved diagram changes?', discard: 'Discard', discardChanges: 'Discard changes', canonical: 'Canonical map', needsConfirm: 'Draft · needs confirmation',
  revision: 'Revision {n}', unsaved: ' • Unsaved changes', saved: ' • Saved', saveDraft: 'Save draft', confirmTitle: 'Confirm this as the canonical map?',
  confirmBody: 'The current components and dependencies become the reference architecture newcomers learn from, with your name and this revision on it. It is then locked: later changes go through an architecture change request, or a project manager unlocks it to edit it as a draft.',
  confirmDiagram: 'Confirm diagram', lockedTitle: 'This diagram is confirmed and locked',
  lockedBody: 'Components and dependencies change through an architecture change request in the Approval Queue, which moves the baseline when it is approved. Path prefixes can still be mapped. To edit the diagram here instead, unlock it.',
  unlockTitle: 'Unlock the confirmed diagram?', unlockBody: 'It becomes a draft: newcomers no longer see it as the canonical map, and its baseline commit is cleared until someone confirms it again.', unlock: 'Unlock', unlockEdit: 'Unlock to edit',
  map: 'Component map', arrows: 'Dependency arrows point from caller to target.', selectLocked: 'Select a component to map its paths; unlock the diagram to change it.',
  addComponent: 'Add component', diagramFor: 'Component diagram for {project}', components: 'Components',
  pathsOf: 'Paths of {name}', noPaths: 'No paths mapped yet', edit: 'Edit', removeTitle: 'Remove {name}?', removeBody: 'Connected dependencies will also be removed.', remove: 'Remove',
  dependencies: 'Dependencies', addDependency: 'Add dependency', noDependencies: 'No dependencies', removeDependency: 'Remove this dependency?', mapPaths: 'Map paths', editComponent: 'Edit component',
  apply: 'Apply changes', unique: 'Component names must be unique.', nameNeeded: 'A component needs a name.', name: 'Name', type: 'Type', responsibility: 'Responsibility', prefixes: 'Path prefixes',
  prefixesExtra: 'Folders or files in the repository that belong to this component, e.g. BE/src/billing. Type to pick a folder of the newest mined commit, or write a path and press Enter. A path can belong to one component only; the longest matching path wins. Changing paths keeps the diagram confirmed.',
  takenBy: 'already {name}',
  editDependency: 'Edit dependency', different: 'Choose two different components.', exists: 'This dependency already exists.', source: 'Source (caller)', target: 'Target', protocol: 'Protocol / relationship',
  protocolPlaceholder: 'e.g. HTTPS, publishes events', saveFirst: 'Save or confirm your changes before switching workspace or leaving this page.', title: 'Component Diagram', intro: "Review, edit and confirm this workspace's components.",
  t_layered: 'Layered', t_clean: 'Clean Architecture', t_hexagonal: 'Hexagonal (ports & adapters)', t_mvc: 'MVC', 't_modular-monolith': 'Modular monolith',
  replaceTitle: 'Replace the current diagram?', replaceBody: 'The {n} components and their dependencies in the draft are replaced. Nothing is saved until you save or confirm.',
  replace: 'Replace', started: 'Draft started: {n} components. Review it, then save or confirm.', listTitle: 'All boxes and arrows as a list',
  'err_not-json': 'The file is not JSON.', 'err_no-diagram': 'The file has no components and dependencies arrays.', 'err_too-large': 'The file has too many components or dependencies.',
  'err_no-name': 'A component in the file has no name.', 'err_duplicate-name': 'Two components in the file are named "{detail}".', 'err_unknown-endpoint': 'A dependency points to a component not in the file ({detail}).',
}, {
  needOne: 'Hãy thêm ít nhất một thành phần trước khi xác nhận.', confirmed: 'Đã xác nhận sơ đồ thành phần.', draftSaved: 'Đã lưu bản nháp sơ đồ.', unlocked: 'Đã mở khoá sơ đồ: giờ là bản nháp.',
  export: 'Xuất sơ đồ đã lưu', discardTitle: 'Bỏ các thay đổi chưa lưu của sơ đồ?', discard: 'Bỏ', discardChanges: 'Bỏ thay đổi', canonical: 'Bản đồ chính thức', needsConfirm: 'Nháp · cần xác nhận',
  revision: 'Phiên bản {n}', unsaved: ' • Có thay đổi chưa lưu', saved: ' • Đã lưu', saveDraft: 'Lưu nháp', confirmTitle: 'Xác nhận đây là bản đồ chính thức?',
  confirmBody: 'Các thành phần và phụ thuộc hiện tại sẽ thành kiến trúc tham chiếu cho người mới học, kèm tên bạn và phiên bản này. Sau đó sơ đồ bị khoá: thay đổi về sau đi qua yêu cầu thay đổi kiến trúc, hoặc quản lý dự án mở khoá để sửa như bản nháp.',
  confirmDiagram: 'Xác nhận sơ đồ', lockedTitle: 'Sơ đồ này đã được xác nhận và khoá',
  lockedBody: 'Thành phần và phụ thuộc thay đổi qua yêu cầu thay đổi kiến trúc trong Hàng đợi phê duyệt, yêu cầu được duyệt sẽ dời mốc chuẩn. Vẫn ánh xạ được tiền tố đường dẫn. Để sửa trực tiếp ở đây, hãy mở khoá.',
  unlockTitle: 'Mở khoá sơ đồ đã xác nhận?', unlockBody: 'Sơ đồ sẽ thành bản nháp: người mới không còn thấy nó là bản đồ chính thức, và commit mốc chuẩn bị xoá cho tới khi có người xác nhận lại.', unlock: 'Mở khoá', unlockEdit: 'Mở khoá để sửa',
  map: 'Bản đồ thành phần', arrows: 'Mũi tên phụ thuộc hướng từ bên gọi tới bên được gọi.', selectLocked: 'Chọn một thành phần để ánh xạ đường dẫn; mở khoá sơ đồ để thay đổi nó.',
  addComponent: 'Thêm thành phần', diagramFor: 'Sơ đồ thành phần của {project}', components: 'Thành phần',
  pathsOf: 'Đường dẫn của {name}', noPaths: 'Chưa ánh xạ đường dẫn nào', edit: 'Sửa', removeTitle: 'Xoá {name}?', removeBody: 'Các phụ thuộc nối với nó cũng sẽ bị xoá.', remove: 'Xoá',
  dependencies: 'Phụ thuộc', addDependency: 'Thêm phụ thuộc', noDependencies: 'Không có phụ thuộc', removeDependency: 'Xoá phụ thuộc này?', mapPaths: 'Ánh xạ đường dẫn', editComponent: 'Sửa thành phần',
  apply: 'Áp dụng', unique: 'Tên thành phần phải là duy nhất.', nameNeeded: 'Thành phần cần có tên.', name: 'Tên', type: 'Loại', responsibility: 'Trách nhiệm', prefixes: 'Tiền tố đường dẫn',
  takenBy: 'đã thuộc {name}',
  prefixesExtra: 'Thư mục hoặc tệp trong repository thuộc về thành phần này, vd. BE/src/billing. Gõ để chọn thư mục của commit mới nhất đã mining, hoặc nhập đường dẫn rồi nhấn Enter. Một đường dẫn chỉ thuộc một thành phần; đường dẫn khớp dài nhất được ưu tiên. Đổi đường dẫn vẫn giữ sơ đồ ở trạng thái đã xác nhận.',
  editDependency: 'Sửa phụ thuộc', different: 'Hãy chọn hai thành phần khác nhau.', exists: 'Phụ thuộc này đã có.', source: 'Nguồn (bên gọi)', target: 'Đích', protocol: 'Giao thức / quan hệ',
  protocolPlaceholder: 'vd. HTTPS, phát sự kiện', saveFirst: 'Hãy lưu hoặc xác nhận thay đổi trước khi đổi không gian làm việc hoặc rời trang.', title: 'Sơ đồ thành phần', intro: 'Xem, sửa và xác nhận các thành phần của không gian làm việc này.',
  t_layered: 'Phân tầng (Layered)', t_clean: 'Clean Architecture', t_hexagonal: 'Hexagonal (ports & adapters)', t_mvc: 'MVC', 't_modular-monolith': 'Modular monolith',
  replaceTitle: 'Thay sơ đồ hiện tại?', replaceBody: '{n} thành phần và các phụ thuộc trong bản nháp sẽ bị thay. Chưa có gì được lưu cho tới khi bạn lưu hoặc xác nhận.',
  replace: 'Thay', started: 'Đã tạo bản nháp: {n} thành phần. Hãy xem lại rồi lưu hoặc xác nhận.', listTitle: 'Danh sách các ô và mũi tên',
  'err_not-json': 'Tệp không phải JSON.', 'err_no-diagram': 'Tệp không có mảng components và dependencies.', 'err_too-large': 'Tệp có quá nhiều thành phần hoặc phụ thuộc.',
  'err_no-name': 'Một thành phần trong tệp không có tên.', 'err_duplicate-name': 'Hai thành phần trong tệp cùng tên "{detail}".', 'err_unknown-endpoint': 'Một phụ thuộc trỏ tới thành phần không có trong tệp ({detail}).',
});

const newId = () => crypto.randomUUID();
/** The one message about the last step on the canvas, with its undo button; the next step replaces it. */
const LAST_STEP = 'diagram-step';
type FromCode = { detail: Detail; content: string } | null;
/** What a step can change, and undo brings back. */
type State = { draft: Diagram; rules: Rule[]; fromCode: FromCode };
/** What a draft from the code consists of, positions aside: moving boxes about is no reason to ask before replacing it. */
const contentOf = (d: DiagramContent) => JSON.stringify([d.components.map(c => [c.id, c.name, c.kind, c.description, c.pathPrefixes]), d.dependencies.map(e => [e.source, e.target, e.label])]);

function DiagramEditor({ project, onDirtyChange }: { project: string; onDirtyChange: (dirty: boolean) => void }) {
  const { data, save, saving, loading, loadError, loadErrorMessage, conflictError, reload, loadVersion } = useWorkspace(project);
  const { message, modal } = App.useApp();
  const m = useMessages(MSG);
  const [draft, setDraft] = useState<Diagram>(data.diagram);
  const [component, setComponent] = useState<Component | undefined>();
  const [edgeOpen, setEdgeOpen] = useState(false);
  const [editingEdge, setEditingEdge] = useState<Dependency | null>(null);
  const [componentForm] = Form.useForm<Component>();
  const [edgeForm] = Form.useForm<Dependency>();
  const w = useMessages(SETUP);
  const [rules, setRules] = useState<Rule[]>(data.rules);
  // The files and imports of the newest mined commit: they fill the start cards, the folders and the arrows to decide.
  const [code, setCode] = useState<Code | null>(null);
  const [codeState, setCodeState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [selected, setSelected] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  // How the current draft came from the code; another level of detail replaces it without asking while it is untouched.
  const [fromCode, setFromCode] = useState<FromCode>(null);
  const [history, setHistory] = useState<History<State>>(noHistory);
  const [editing, setEditing] = useState<Editing | null>(null);
  // Raised when the boxes are laid out anew, so the canvas shows them all again.
  const [fitKey, setFitKey] = useState(0);
  const [draggedFolder, setDraggedFolder] = useState<LooseFolder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const loadCode = useCallback((signal?: AbortSignal) => fetchCode(project, signal)
    .then(next => { setCode(next); setCodeState('ready'); }, () => { if (!signal?.aborted) setCodeState('failed'); }), [project]);
  useEffect(() => {
    const controller = new AbortController();
    void loadCode(controller.signal);
    return () => controller.abort();
  }, [loadCode]);
  const folders = useMemo(() => folderSuggestions(code?.files ?? []), [code]);
  const templates = useMemo(() => matchTemplates(code?.files ?? [], newId), [code]);
  const codeBoxes = useMemo(() => codeDiagram(code?.files ?? [], DETAIL_BOXES.medium, newId, w('other')).map(c => c.name), [code, w]);
  const covered = useMemo(() => coverage(code?.files ?? [], draft.components), [code, draft.components]);
  const arrows = useMemo(() => (code ? reviewArrows(code, draft, rules) : []), [code, draft, rules]);
  const ahead = useMemo(() => forbiddenAhead(draft, rules, arrows), [draft, rules, arrows]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.diagram) || JSON.stringify(rules) !== JSON.stringify(data.rules);
  useUnsavedChanges(dirty);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  // Take the loaded diagram on first load and after "Load latest version"; a save sets the draft itself.
  const [draftVersion, setDraftVersion] = useState(loadVersion);
  if (draftVersion !== loadVersion) {
    setDraftVersion(loadVersion);
    setDraft(data.diagram);
    setRules(data.rules);
    setFromCode(null);
    setHistory(noHistory);
  }
  // The undo button in a message and the keyboard both outlive the render they were made in.
  const latest = useRef(travel);
  useEffect(() => { latest.current = travel; });
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // A field being written in has its own undo, and a dialog is not the diagram.
      if (e.target instanceof Element && e.target.closest('textarea, [contenteditable="true"], .ant-modal, input:not([readonly], [type="radio"], [role="combobox"])')) return;
      const key = e.key.toLowerCase();
      if (key === 'z' || key === 'y') { e.preventDefault(); latest.current(key === 'y' || e.shiftKey ? redo : undo); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);

  if (loading) return <div className="py-20 flex justify-center"><Spin /></div>;
  const options = draft.components.map(c => ({ label: c.name, value: c.id }));
  // A folder already mapped to another component is shown but cannot be picked again (MSG24).
  function foldersFor(id?: string) {
    const owner = new Map(draft.components.filter(c => c.id !== id).flatMap(c => c.pathPrefixes.map(p => [p, c.name] as const)));
    return folders.map(path => {
      const by = owner.get(path);
      return { value: path, disabled: !!by, label: by ? <span className="flex justify-between gap-3"><span className="font-mono">{path}</span><span className="text-xs">{m('takenBy', { name: by })}</span></span> : <span className="font-mono">{path}</span> };
    });
  }
  // A confirmed diagram is locked: the server refuses to change its components or dependencies (409 DIAGRAM_LOCKED) until
  // it is unlocked, or changes it through an approved architecture change request. Mapping files with path prefixes is
  // not a change of that content, so it stays possible and keeps the confirmation.
  const locked = !!data.diagram.confirmedAt;
  const savedRules = new Set(data.rules.map(r => r.id));
  const nameOf = (id: string) => draft.components.find(c => c.id === id)?.name ?? '';
  const current = draft.components.find(c => c.id === selected);
  /** Every change of the diagram or its rules goes through here, so every one of them can be taken back. */
  function update(next: Diagram, nextRules = rules) {
    message.destroy(LAST_STEP);
    if (JSON.stringify([next.components, next.dependencies, nextRules]) === JSON.stringify([draft.components, draft.dependencies, rules])) return;
    setHistory(record(history, { draft, rules, fromCode }));
    show(next, nextRules);
  }
  function show(next: Diagram, nextRules: Rule[]) {
    setRules(nextRules);
    const keep = data.diagram.confirmedAt && sameConfirmedContent(next, data.diagram);
    setDraft(keep
      ? { ...next, confirmedAt: data.diagram.confirmedAt, confirmedByName: data.diagram.confirmedByName, confirmedRevision: data.diagram.confirmedRevision }
      : { ...next, confirmedAt: null, confirmedByName: null, confirmedRevision: null });
  }
  function travel(step: typeof undo | typeof redo) {
    const to = step<State>(history, { draft, rules, fromCode });
    if (!to || saving) return;
    message.destroy(LAST_STEP);
    setHistory(to.history); setEditing(null);
    show(to.state.draft, to.state.rules);
    setFromCode(to.state.fromCode);
  }
  /** Says what a step on the canvas did, with the way back right there. */
  function did(text: string) {
    void message.open({ key: LAST_STEP, type: 'success', duration: 6, content: <span>{text} <Button type="link" size="small" onClick={() => latest.current(undo)}>{w('undo')}</Button></span> });
  }
  function decide(next: Decided) { update({ ...draft, ...next.draft }, next.rules); }
  async function persist(confirm: boolean) {
    if (confirm && !draft.components.length) { message.error(m('needOne')); return; }
    // Sending the stored confirmation time back means "keep it"; null means "not confirmed".
    const next = { ...draft, revision: data.diagram.revision, confirmedAt: confirm ? new Date().toISOString() : draft.confirmedAt };
    const named = nameNewRules(rules, savedRules, draft.components, (source, target) => w('ruleName', { source, target }));
    const saved = await save({ ...data, diagram: next, rules: named });
    if (saved) {
      setDraft(saved.diagram);
      setRules(saved.rules);
      setFromCode(null);
      setHistory(noHistory);
      message.destroy(LAST_STEP);
      message.success(confirm ? m('confirmed') : m('draftSaved'));
    }
  }
  async function unlock() {
    const saved = await save({ ...data, diagram: { ...data.diagram, confirmedAt: null } });
    if (saved) {
      setDraft(saved.diagram);
      setHistory(noHistory);
      message.success(m('unlocked'));
    }
  }
  function editComponent(value: Component) {
    setComponent(value); componentForm.resetFields();
    componentForm.setFieldsValue(value);
  }
  // CF-10: start the draft from the code, a template or a file; a draft with something in it is replaced only on request.
  function start(content: DiagramContent, then?: () => void) {
    const apply = () => {
      update({ ...draft, ...content }, data.rules);
      setSelected(null); setChoosing(false); setFromCode(null); setEditing(null); setFitKey(k => k + 1);
      then?.();
      message.success(m('started', { n: content.components.length }));
    };
    const untouched = fromCode?.content === contentOf(draft) && rules.every(r => savedRules.has(r.id));
    if (!draft.components.length || untouched) { apply(); return; }
    modal.confirm({ title: m('replaceTitle'), content: m('replaceBody', { n: draft.components.length }), okText: m('replace'), okButtonProps: { danger: true }, onOk: apply });
  }
  function loadFromCode(detail: Detail) {
    if (!code) return;
    const content = startFromCode(code, detail, newId, w('other'));
    start(content, () => setFromCode({ detail, content: contentOf(content) }));
  }
  async function importFile(file: File) {
    const result = parseDiagramImport(await file.text(), newId);
    if ('error' in result) { message.error(m(`err_${result.error}` as `err_${ImportError}`, { detail: result.detail ?? '' })); return; }
    start(result.diagram);
  }
  const taken = (id: string, name: string) => draft.components.some(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase());
  const change = (id: string, next: Partial<Component>) => update({ ...draft, components: draft.components.map(c => (c.id === id ? { ...c, ...next } : c)) });
  function rename(id: string, raw: string): string | null {
    const name = raw.trim();
    if (!name || taken(id, name)) return m(name ? 'unique' : 'nameNeeded');
    change(id, { name });
    return null;
  }
  function setPrefixes(id: string, values: string[]): string | null {
    const checked = checkPathPrefixes(values);
    if ('error' in checked) return checked.error;
    const problem = prefixOverlap(id, nameOf(id), checked.prefixes, draft.components);
    if (!problem) change(id, { pathPrefixes: checked.prefixes });
    return problem;
  }
  function putFolder(folder: LooseFolder, into: string | null) {
    if (into) { update({ ...draft, components: giveFolders(draft.components, into, folder.prefixes) }); return; }
    setSelected(addBox(folder.path.split('/').pop() || w('rootFiles'), folder.prefixes));
  }
  /** A new box, at the given place or below the others. */
  function addBox(wanted: string, pathPrefixes: string[] = [], at?: Point): string {
    const id = newId(), base = wanted.slice(0, 74);
    let name = base;
    for (let n = 2; taken(id, name); n++) name = `${base} (${n})`;
    const below = Math.max(40, ...[...diagramPositions(draft.components).values()].map(p => p.y + 140));
    const keep = (v: number) => Math.round(Math.min(Math.max(0, v), MAX_COORDINATE));
    const place = at ? { x: keep(at.x - BOX.width / 2), y: keep(at.y - BOX.height / 2) } : { x: 30, y: keep(below) };
    update({ ...draft, components: [...draft.components, { id, name, kind: 'Service', description: '', pathPrefixes, ...place }] });
    if (!at) setFitKey(k => k + 1);
    return id;
  }
  /** Drawn by hand: the box is there at once, with its name ready to be written over. */
  function drawBox(at?: Point) {
    setChoosing(false);
    setEditing({ kind: 'box', id: addBox(w('newBoxName'), [], at) });
  }
  function merge(from: string, into: string) {
    decide(mergeComponents(draft, rules, from, into));
    setSelected(into);
    did(w('mergedInto', { from: nameOf(from), into: nameOf(into) }));
  }
  const allow = (source: string, target: string) => decide(allowArrow(draft, rules, savedRules, source, target, newId));
  const forbid = (source: string, target: string) => decide(forbidArrow(draft, rules, source, target, newId, w('ruleWhy')));
  const isDrawn = (source: string, target: string) => draft.dependencies.some(d => d.source === source && d.target === target);
  function link(source: string, target: string) {
    if (isDrawn(source, target)) { message.info(w('alreadyThere')); return; }
    allow(source, target);
    did(w('didAllow', { source: nameOf(source), target: nameOf(target) }));
  }
  function removeComponent(id: string) {
    update({ ...draft, components: draft.components.filter(x => x.id !== id), dependencies: draft.dependencies.filter(e => e.source !== id && e.target !== id) });
    if (selected === id) setSelected(null);
    did(w('didRemoveBox', { name: nameOf(id) }));
  }
  const arrange = () => { update({ ...draft, components: layered(draft.components, arrows.length ? arrows : draft.dependencies.map(d => ({ ...d, count: 1 }))) }); setFitKey(k => k + 1); };
  const boxItems = (box: Component) => boxMenu({
    m: w, box, locked, loose: covered.loose, others: draft.components.filter(c => c.id !== box.id), linked: new Set(draft.dependencies.filter(d => d.source === box.id).map(d => d.target)),
    act: {
      rename: () => setEditing({ kind: 'box', id: box.id }), kind: kind => change(box.id, { kind }), link: to => link(box.id, to), merge: into => merge(box.id, into), remove: () => removeComponent(box.id), details: () => editComponent(box),
      putFolder: folder => putFolder(folder, box.id), dropFolder: path => { setPrefixes(box.id, box.pathPrefixes.filter(p => p !== path)); },
    },
  });
  function menuFor(target: MenuTarget) {
    if (target.kind === 'canvas') return canvasMenu({ m: w, locked, canUndo: !!history.past.length, canRedo: !!history.future.length, act: { add: () => drawBox(target.at), arrange, undo: () => travel(undo), redo: () => travel(redo) } });
    if (target.kind === 'box') { const box = draft.components.find(c => c.id === target.id); return box ? boxItems(box) : []; }
    const { source, target: to } = target, names = { source: nameOf(source), target: nameOf(to) };
    const inCode = arrows.find(a => arrowKey(a.source, a.target) === arrowKey(source, to));
    return arrowMenu({
      m: w, title: `${names.source} → ${names.target}${inCode ? ` · ${w('importsCount', { count: inCode.count })}` : ''}`, locked, inCode: !!inCode,
      state: inCode?.state ?? (isDrawn(source, to) ? 'allowed' : 'forbidden'),
      act: {
        allow: () => link(source, to), forbid: () => { forbid(source, to); did(w('didForbid', names)); },
        clear: () => { decide(clearArrow(draft, rules, savedRules, source, to)); did(w('didClear', names)); },
        reverse: () => { decide(reverseArrow(draft, rules, savedRules, source, to, newId)); did(w('didReverse', { source: names.target, target: names.source })); },
        label: () => setEditing({ kind: 'label', source, target: to }),
      },
    });
  }
  /** The text written on the canvas: a box name or an arrow label. */
  function writeText(text: string): string | null {
    if (editing?.kind === 'box') return rename(editing.id, text);
    if (!editing || !text.trim()) return w('labelNeeded');
    update({ ...draft, dependencies: draft.dependencies.map(d => (d.source === editing.source && d.target === editing.target ? { ...d, label: text.trim() } : d)) });
    return null;
  }
  function askConfirm() {
    const unprotected = !!code?.files.length && !covered.mapped;
    modal.confirm({
      title: m('confirmTitle'), width: 560, okText: unprotected ? w('confirmAnyway') : m('confirmDiagram'), okButtonProps: { danger: unprotected }, onOk: () => persist(true),
      content: <div className="space-y-3"><p>{m('confirmBody')}</p><ConfirmSummary code={code} failed={codeState === 'failed'} components={draft.components} arrows={arrows} /></div>,
    });
  }
  const canStart = !locked && !loadError;
  const showStart = canStart && (choosing || !draft.components.length);
  return <div className="space-y-5">
    <StorageError visible={loadError} message={loadErrorMessage} onRetry={reload} />
    <ConflictAlert error={conflictError} dirty={dirty} onReload={reload} />
    <div className="flex flex-wrap gap-2"><Button onClick={() => downloadText('component-diagram.json', JSON.stringify({ project, diagram: data.diagram, source: 'archtime' }, null, 2))} disabled={loadError}>{m('export')}</Button><Button disabled={!dirty} onClick={() => modal.confirm({ title: m('discardTitle'), okText: m('discard'), okButtonProps: { danger: true }, onOk: () => { setDraft(data.diagram); setRules(data.rules); setSelected(null); setFromCode(null); setHistory(noHistory); setEditing(null); message.destroy(LAST_STEP); } })}>{m('discardChanges')}</Button>{canStart && !showStart && <Button onClick={() => setChoosing(true)}>{w('startOver')}</Button>}</div>
    <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" aria-label={w('importJson')}
      onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file); }} />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2"><Tooltip title={MAP_KIND.canonical.description}><Tag color={draft.confirmedAt ? 'green' : 'gold'}>{draft.confirmedAt ? m('canonical') : m('needsConfirm')}</Tag></Tooltip><span className="text-xs text-[var(--at-muted)]">{m('revision', { n: data.diagram.revision })}{dirty ? m('unsaved') : m('saved')}</span></div>
      <div className="flex flex-wrap gap-2"><Button icon={<Save size={14} />} loading={saving} disabled={!dirty || loadError} onClick={() => persist(false)}>{m('saveDraft')}</Button><Button type="primary" icon={<CheckCircle2 size={14} />} disabled={loadError || saving || codeState === 'loading' || !draft.components.length || (!!draft.confirmedAt && !dirty)} onClick={askConfirm}>{m('confirmDiagram')}</Button></div>
    </div>
    {draft.confirmedAt && <p className="text-xs text-[var(--at-muted)]">{canonicalSummary(canonicalStatus(draft), iso => formatDateTime(iso))}</p>}
    {locked && <Alert type="info" showIcon icon={<Lock size={16} />} title={m('lockedTitle')} description={m('lockedBody')} action={<Button size="small" icon={<LockOpen size={14} />} loading={saving} disabled={loadError || dirty} onClick={() => modal.confirm({ title: m('unlockTitle'), content: m('unlockBody'), okText: m('unlock'), onOk: unlock })}>{m('unlockEdit')}</Button>} />}
    {showStart && <StartCards project={project} code={code} boxes={codeBoxes} codeState={codeState} templates={templates} templateName={key => m(`t_${key}` as `t_${TemplateKey}`)}
      onRetry={() => { setCodeState('loading'); void loadCode(); }} onCode={() => loadFromCode('medium')} onDraw={() => drawBox()} onImport={() => fileRef.current?.click()}
      onTemplate={match => start({ ...match.diagram, components: layered(match.diagram.components, match.diagram.dependencies.map(d => ({ ...d, count: 1 }))) })}
      onCancel={draft.components.length ? () => setChoosing(false) : undefined} />}
    {!showStart && draft.components.length > 0 && <>
      {!!code?.files.length && <FolderTray {...covered} components={draft.components} locked={locked} onPut={putFolder} onDragging={setDraggedFolder} />}
      <div className={panel}>
        <div className="flex flex-wrap justify-between gap-3 mb-4">
          <div className="min-w-0 flex-1 basis-80"><h3 className="text-lg font-semibold">{m('map')}</h3><p className="text-xs text-[var(--at-muted)] mt-1">{m('arrows')} {locked ? m('selectLocked') : w('selectHint')} {w('viewHint')}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            {fromCode && !locked && <span className="flex items-center gap-2 text-xs text-[var(--at-muted)]">{w('detail')}<Segmented<Detail> size="small" aria-label={w('detail')} value={fromCode.detail} options={(['few', 'medium', 'many'] as const).map(value => ({ value, label: w(value) }))} onChange={loadFromCode} /></span>}
            <Tooltip title={`${w('undo')} (Ctrl+Z)`}><Button size="small" aria-label={w('undo')} icon={<Undo2 size={14} />} disabled={!history.past.length} onClick={() => travel(undo)} /></Tooltip>
            <Tooltip title={`${w('redo')} (Ctrl+Y)`}><Button size="small" aria-label={w('redo')} icon={<Redo2 size={14} />} disabled={!history.future.length} onClick={() => travel(redo)} /></Tooltip>
            <Button size="small" onClick={arrange}>{w('arrange')}</Button>
            <Button size="small" icon={<Plus size={14} />} disabled={locked} onClick={() => drawBox()}>{m('addComponent')}</Button>
          </div>
        </div>
        <DiagramCanvas components={draft.components} dependencies={draft.dependencies} arrows={arrows} ahead={ahead} selected={selected} locked={locked} label={m('diagramFor', { project })} fitKey={fitKey}
          menuFor={menuFor} editing={editing} onEdit={setEditing} onText={writeText} onTextEnd={() => setEditing(null)}
          onSelect={setSelected} onMove={change} onLink={link} onDropFolder={id => { if (draggedFolder) putFolder(draggedFolder, id); }} />
      </div>
      {current && <SelectedComponent component={current} menu={boxItems(current)} onDropFolder={path => { setPrefixes(current.id, current.pathPrefixes.filter(p => p !== path)); }} onClose={() => setSelected(null)} />}
      {codeState === 'failed' && <Alert type="warning" showIcon title={w('codeFailed')} action={<Button size="small" onClick={() => { setCodeState('loading'); void loadCode(); }}>{w('retry')}</Button>} />}
      {!!code?.files.length && <ArrowReview arrows={arrows} nameOf={nameOf} locked={locked} onAllow={a => allow(a.source, a.target)} onForbid={a => forbid(a.source, a.target)}
          onAllowRest={() => decide(arrows.filter(a => a.state === 'undecided').reduce<Decided>((d, a: ReviewedArrow) => allowArrow(d.draft, d.rules, savedRules, a.source, a.target, newId), { draft, rules }))} />}
    <details className={panel}><summary className="cursor-pointer font-semibold">{m('listTitle')}</summary>
    <div className="grid xl:grid-cols-2 gap-5 mt-4">
      <section className={panel}><h3 className="font-semibold mb-4">{m('components')} <span className="text-[var(--at-muted)]">/ {draft.components.length}</span></h3><div className="divide-y divide-[var(--at-line)]">{draft.components.map(c => <div key={c.id} className="py-3 flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-sm break-words">{c.name} <Tag>{c.kind}</Tag></p><p className="text-xs text-[var(--at-muted)] break-words mt-1">{c.description}</p>{c.pathPrefixes.length ? <p className="text-xs font-mono break-all mt-1" aria-label={m('pathsOf', { name: c.name })}>{c.pathPrefixes.join(', ')}</p> : <p className="text-xs text-[var(--at-warn)] mt-1">{m('noPaths')}</p>}</div><div className="flex shrink-0 gap-1"><Button size="small" onClick={() => editComponent(c)}>{m('edit')}</Button><Popconfirm disabled={locked} title={m('removeTitle', { name: c.name })} description={m('removeBody')} onConfirm={() => removeComponent(c.id)}><Button size="small" danger disabled={locked}>{m('remove')}</Button></Popconfirm></div></div>)}</div></section>
      <section className={panel}><div className="flex justify-between gap-3 mb-4"><h3 className="font-semibold">{m('dependencies')} / {draft.dependencies.length}</h3><Button size="small" disabled={locked || draft.components.length < 2} onClick={() => { edgeForm.resetFields(); setEditingEdge(null); setEdgeOpen(true); }}>{m('addDependency')}</Button></div>{!draft.dependencies.length && <Empty description={m('noDependencies')} image={Empty.PRESENTED_IMAGE_SIMPLE} />}<div className="divide-y divide-[var(--at-line)]">{draft.dependencies.map(e => <div className="py-3 flex items-center justify-between gap-3" key={e.id}><div className="text-sm"><p>{draft.components.find(c => c.id === e.source)?.name} → {draft.components.find(c => c.id === e.target)?.name}</p><p className="text-xs text-[var(--at-muted)] mt-1">{e.label}</p></div><div className="flex gap-1"><Button size="small" disabled={locked} onClick={() => { setEditingEdge(e); edgeForm.setFieldsValue(e); setEdgeOpen(true); }}>{m('edit')}</Button><Popconfirm disabled={locked} title={m('removeDependency')} onConfirm={() => update({ ...draft, dependencies: draft.dependencies.filter(x => x.id !== e.id) })}><Button size="small" danger disabled={locked}>{m('remove')}</Button></Popconfirm></div></div>)}</div></section>
    </div>
    </details>
    </>}
    <Modal title={locked ? m('mapPaths') : m('editComponent')} open={component !== undefined} onCancel={() => setComponent(undefined)} onOk={() => componentForm.submit()} okText={m('apply')}>
      <Form form={componentForm} layout="vertical" onFinish={values => {
        const name = values.name.trim();
        if (!component) return;
        if (taken(component.id, name)) { message.error(m('unique')); return; }
        const checked = checkPathPrefixes(values.pathPrefixes ?? []);
        const pathProblem = 'error' in checked ? checked.error : prefixOverlap(component.id, name, checked.prefixes, draft.components);
        if (pathProblem || 'error' in checked) { componentForm.setFields([{ name: 'pathPrefixes', errors: [pathProblem ?? ''] }]); return; }
        change(component.id, { ...values, name, description: values.description?.trim() ?? '', pathPrefixes: checked.prefixes }); setComponent(undefined);
      }}>
        <Form.Item name="name" label={m('name')} rules={[{ required: true, whitespace: true, max: 80 }]}><Input maxLength={80} disabled={locked} /></Form.Item>
        <Form.Item name="kind" label={m('type')} rules={[{ required: true }]}><Select disabled={locked} options={COMPONENT_KINDS.map(value => ({ value, label: value }))} /></Form.Item>
        <Form.Item name="description" label={m('responsibility')}><Input.TextArea rows={3} maxLength={1000} disabled={locked} /></Form.Item>
        <Form.Item name="pathPrefixes" label={m('prefixes')} extra={m('prefixesExtra')}>
          <Select mode="tags" suffixIcon={null} tokenSeparators={[',', ' ']} placeholder="BE/src/billing" aria-label={m('prefixes')}
            options={foldersFor(component?.id)} optionFilterProp="value" notFoundContent={null} listHeight={240} />
        </Form.Item>
      </Form>
    </Modal>
    <Modal title={editingEdge ? m('editDependency') : m('addDependency')} open={edgeOpen} onCancel={() => setEdgeOpen(false)} onOk={() => edgeForm.submit()}>
      <Form form={edgeForm} layout="vertical" onFinish={values => {
        if (values.source === values.target) { message.error(m('different')); return; }
        if (draft.dependencies.some(e => e.id !== editingEdge?.id && e.source === values.source && e.target === values.target)) { message.error(m('exists')); return; }
        const next = { ...values, label: values.label.trim(), id: editingEdge?.id ?? crypto.randomUUID() };
        update({ ...draft, dependencies: editingEdge ? draft.dependencies.map(e => e.id === editingEdge.id ? next : e) : [...draft.dependencies, next] }); setEdgeOpen(false);
      }}>
        <Form.Item name="source" label={m('source')} rules={[{ required: true }]}><Select options={options} /></Form.Item><Form.Item name="target" label={m('target')} rules={[{ required: true }]}><Select options={options} /></Form.Item><Form.Item name="label" label={m('protocol')} rules={[{ required: true, whitespace: true }]}><Input maxLength={40} placeholder={m('protocolPlaceholder')} /></Form.Item>
      </Form>
    </Modal>
    {dirty && <p role="status" className="text-xs text-[var(--at-warn)]">{m('saveFirst')}</p>}
  </div>;
}

export default function ComponentDiagram() {
  const m = useMessages(MSG);
  return <WorkspacePage title={m('title')} description={m('intro')}>{(project, onDirtyChange) => <DiagramEditor project={project} onDirtyChange={onDirtyChange} />}</WorkspacePage>;
}
