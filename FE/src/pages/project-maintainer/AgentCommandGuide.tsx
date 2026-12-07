import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Select } from 'antd';
import { Check, Copy } from 'lucide-react';
import { apiRequest } from '@/api/client';
import { commandGuide, guideComponentOf, guideScript, suggestFiles, suggestTasks } from '@/features/agent-access';
import type { FileSuggestion, GuideComponent, Shell, TaskSuggestion } from '@/features/agent-access';
import { normalizePathPrefix } from '@/features/path-prefixes';
import { getRepositoryFiles } from '@/features/project-data';
import { fetchTaskBoard } from '@/features/tasks';
import { defineMessages, useMessages } from '@/i18n/define';

/** More than this many files makes a block nobody reads to the end. */
const MAX_FILES = 10;

const MSG = defineMessages({
  intro: 'Copy and paste into {shell}. The commands already hold this token.',
  introNoToken: 'Copy and paste into {shell}, after putting your token in place of atk_... on the first line.',
  powershell: 'PowerShell', bash: 'a Bash terminal',
  usePowershell: 'On Windows? Use the PowerShell commands', useBash: 'On macOS, Linux or Git Bash? Use the Bash commands',
  files: 'Files to ask about', filesPlaceholder: 'Pick files, or type a path from the root of the repository and press Enter',
  filesExtra: 'One command per file, up to {n}. Any path works, even a file not written yet.',
  cToken: 'The token, for this terminal (an agent started from it reads it too)',
  cFile: 'What may {file} depend on? ({component})', cFileNone: 'What may {file} depend on? (no component covers this path yet)',
  cTask: 'The context of task {task}: its commits, the components they touched and their rules',
  cAgentsMd: 'Save AGENTS.md here (run it at the root of the repository)',
  notConfirmed: 'The component diagram is not confirmed yet: the commands answer 409 until a maintainer confirms it.',
  errors: '401: the token is wrong, revoked, expired or from another ArchTime server. 409: the diagram is not confirmed.',
  copy: 'Copy all', copied: 'Copied', copyFailed: 'Could not copy: select the commands and copy them by hand.', commands: 'Commands to run',
}, {
  intro: 'Sao chép rồi dán vào {shell}. Lệnh đã có sẵn token này.',
  introNoToken: 'Sao chép rồi dán vào {shell}, sau khi thay atk_... ở dòng đầu bằng token của bạn.',
  powershell: 'PowerShell', bash: 'terminal Bash',
  usePowershell: 'Dùng Windows? Xem lệnh PowerShell', useBash: 'Dùng macOS, Linux hoặc Git Bash? Xem lệnh Bash',
  files: 'Tệp cần hỏi', filesPlaceholder: 'Chọn tệp, hoặc gõ đường dẫn tính từ gốc repository rồi nhấn Enter',
  filesExtra: 'Mỗi tệp một lệnh, tối đa {n} tệp. Đường dẫn nào cũng được, kể cả tệp chưa viết.',
  cToken: 'Token cho terminal này (agent mở từ terminal này cũng đọc được)',
  cFile: '{file} được phụ thuộc vào đâu? ({component})', cFileNone: '{file} được phụ thuộc vào đâu? (chưa thành phần nào chứa đường dẫn này)',
  cTask: 'Ngữ cảnh của task {task}: commit, các thành phần đã đụng tới và quy tắc của chúng',
  cAgentsMd: 'Lưu AGENTS.md vào đây (chạy ở thư mục gốc của repository)',
  notConfirmed: 'Sơ đồ thành phần chưa được xác nhận: các lệnh trả lỗi 409 tới khi người bảo trì xác nhận.',
  errors: '401: token sai, đã thu hồi, hết hạn hoặc của server ArchTime khác. 409: sơ đồ chưa được xác nhận.',
  copy: 'Sao chép tất cả', copied: 'Đã sao chép', copyFailed: 'Không sao chép được: hãy bôi đen các lệnh rồi tự sao chép.', commands: 'Các lệnh cần chạy',
});

type Sources = { confirmed: boolean; components: GuideComponent[]; files: FileSuggestion[]; task: TaskSuggestion | null };
type RawWorkspace = { data?: { workspace?: { diagram?: { confirmedAt?: unknown; components?: { id?: unknown; name?: unknown; pathPrefixes?: unknown }[] } } } };

const defaultShell = (): Shell => (typeof navigator !== 'undefined' && /windows/i.test(navigator.userAgent) ? 'powershell' : 'bash');

function componentsOf(body: RawWorkspace): GuideComponent[] {
  return (body.data?.workspace?.diagram?.components ?? []).flatMap(c => (typeof c.id === 'string' && typeof c.name === 'string'
    ? [{ id: c.id, name: c.name, pathPrefixes: Array.isArray(c.pathPrefixes) ? c.pathPrefixes.filter((p): p is string => typeof p === 'string' && !!p) : [] }]
    : []));
}

/** Files of the components and an imported task of this workspace to put in the commands, and whether its diagram is confirmed. */
async function loadSources(project: string, signal: AbortSignal): Promise<Sources> {
  const [workspace, files, tasks] = await Promise.all([
    apiRequest<RawWorkspace>(`/projects/${encodeURIComponent(project)}/workspace`, { signal }).catch(() => ({}) as RawWorkspace),
    getRepositoryFiles(project, signal).catch(() => [] as string[]),
    fetchTaskBoard(project, signal).then(board => board.tasks).catch(() => []),
  ]);
  const components = componentsOf(workspace);
  return {
    confirmed: typeof workspace.data?.workspace?.diagram?.confirmedAt === 'string',
    components,
    files: suggestFiles(files, components, 5),
    task: suggestTasks(tasks, 1)[0] ?? null,
  };
}

/**
 * Commands to try a project token by hand, as one block to copy and paste. The person picks the files to ask about
 * (files of this workspace by component, or any typed path); the token and a task of this workspace are filled in.
 */
export default function AgentCommandGuide({ project, token = null }: { project: string; token?: string | null }) {
  const m = useMessages(MSG);
  const [shell, setShell] = useState<Shell>(defaultShell);
  const [sources, setSources] = useState<Sources | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const { message } = App.useApp();

  useEffect(() => {
    const controller = new AbortController();
    loadSources(project, controller.signal).then(found => {
      if (controller.signal.aborted) return;
      setSources(found);
      setFiles(current => (current.length ? current : found.files.slice(0, 1).map(s => s.file)));
    });
    return () => controller.abort();
  }, [project]);

  const options = useMemo(() => {
    const groups = new Map<string, { value: string; label: string }[]>();
    for (const s of sources?.files ?? []) groups.set(s.componentName, [...(groups.get(s.componentName) ?? []), { value: s.file, label: s.file }]);
    return [...groups].map(([label, list]) => ({ label, options: list }));
  }, [sources]);

  /** Typed paths are written the way the server reads them; ones it would refuse ("../x") are dropped. */
  function choose(values: string[]) {
    const clean = values.map(v => normalizePathPrefix(v)).filter((v): v is string => !!v);
    setFiles([...new Set(clean)].slice(0, MAX_FILES));
  }

  const task = sources?.task?.key;
  const script = guideScript(commandGuide({ shell, token, files, task }), {
    token: m('cToken'),
    file: file => {
      const component = guideComponentOf(file, sources?.components ?? []);
      return component ? m('cFile', { file, component: component.name }) : m('cFileNone', { file });
    },
    ...(task ? { task: m('cTask', { task }) } : {}),
    agentsMd: m('cAgentsMd'),
  });
  const shellName = shell === 'powershell' ? m('powershell') : m('bash');

  async function copy() {
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      message.error(m('copyFailed'));
    }
  }

  return <div className="space-y-2">
    <label className="block text-sm">
      <span className="block mb-1">{m('files')}</span>
      <Select id="agent-guide-files" mode="tags" className="w-full" value={files} onChange={choose} options={options} placeholder={m('filesPlaceholder')}
        tokenSeparators={[',']} maxCount={MAX_FILES} optionFilterProp="value" allowClear listHeight={260} />
      <span className="block mt-1 text-xs text-[var(--at-muted)]">{m('filesExtra', { n: MAX_FILES })}</span>
    </label>
    <p className="text-sm !mb-0">{token ? m('intro', { shell: shellName }) : m('introNoToken', { shell: shellName })}</p>
    {sources && !sources.confirmed && <Alert type="warning" showIcon title={m('notConfirmed')} />}
    <div className="relative">
      <Button size="small" icon={copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} onClick={() => void copy()} className="!absolute top-2 right-2 z-[1]">
        {copied ? m('copied') : m('copy')}
      </Button>
      <pre className="text-xs whitespace-pre overflow-x-auto bg-[var(--at-panel-2)] border border-[var(--at-line)] p-3 pt-11 !m-0" aria-label={m('commands')}>{script}</pre>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-[var(--at-muted)] !mb-0">{m('errors')}</p>
      <Button type="link" size="small" className="!px-0 !h-auto !whitespace-normal text-left" onClick={() => setShell(shell === 'powershell' ? 'bash' : 'powershell')}>
        {shell === 'powershell' ? m('useBash') : m('usePowershell')}
      </Button>
    </div>
  </div>;
}
