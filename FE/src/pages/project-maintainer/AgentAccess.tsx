import { useEffect, useState } from 'react';
import { Alert, App, Button, Checkbox, Empty, Form, Input, Modal, Popconfirm, Select, Spin, Tag, Tooltip, Typography } from 'antd';
import { Download, Eye, KeyRound, Plus, Trash2 } from 'lucide-react';
import { WorkspacePage } from './workspace';
import { panel } from './workspace-store';
import {
  DEFAULT_EXPIRY, EXPIRY_CHOICES, STATUS_LABEL, createToken, deleteInactiveTokens, deleteToken, downloadAgentsMd, isInactive, listTokens, mayReveal, revealToken, revokeToken, sortTokens,
} from '@/features/agent-access';
import type { AgentToken } from '@/features/agent-access';
import AgentConnectGuide from './AgentConnectGuide';
import { Details } from '@/components/PageHeader';
import { translateOr } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  loadFailed: 'Could not load the tokens.', createFailed: 'Could not create the token.', revoked: '"{name}" was revoked. Agents using it are refused from now on.', revokeFailed: 'Could not revoke the token.',
  mdFailed: 'Could not generate AGENTS.md.', mdIntro: 'Put it at the root of the repository; download it again after the diagram changes.',
  mdDetails: 'Generated from the confirmed component diagram: components and their paths, allowed dependencies, rules, design decisions and the commit convention.', download: 'Download AGENTS.md',
  tokens: 'Project tokens', tokensIntro: 'One token per agent or machine, for up to 90 days. Project managers can see workspace tokens again and revoke every token; a personal token is shown again only to its owner.',
  personalTag: 'personal', personalBox: 'Personal: only I can see it again',
  tokensDetails: "A token lets an agent read this workspace's architecture context: never its source code, and nothing else of ArchTime. It can be revoked at any time. ArchTime keeps it encrypted, and every time someone sees it again goes into the audit log.", newToken: 'New token', retry: 'Retry',
  noTokens: 'No tokens yet. Create one for each agent or machine, so you can revoke them one by one.', created: ' · created {date}', revokedOn: ' · revoked {date}', expires: ' · expires {date}', lastUsed: ' · last used {date}',
  revokeTitle: 'Revoke "{name}"?', revokeBody: 'Agents using it are refused from their next request.', revoke: 'Revoke',
  show: 'Show token', showFailed: 'Could not show the token.', noCopy: 'Created before tokens could be shown again. Create a new token for the agent, then revoke this one.',
  connectTitle: 'Connect an agent', connectIntro: 'ArchTime is an MCP server: add it to your agent once, and the agent asks it for the rules before changing a file or starting a task.',
  connectPick: 'The setup below has atk_... in place of the token. Use Show token on a token above to get it filled in, with one-click install for Cursor and VS Code.',
  howDetails: 'Before changing a file: which component it belongs to, which components it may and may not depend on, the design decisions about it and the commit convention.',
  howTask: 'Before starting a task: the components the commits of the task touched, and for each the components it may and may not depend on (with the rule and its reason) and its design decisions.',
  howOverview: 'The whole confirmed architecture, the same as AGENTS.md.', toolsTitle: 'The tools the agent gets',
  newTitle: 'New project token', createToken: 'Create token', name: 'Name', nameExtra: 'Who uses it, e.g. Claude Code on my laptop, or CI pipeline.', expiresAfter: 'Expires after', days: '{n} days',
  createdTitle: 'Token "{name}" created', shownTitle: 'Token "{name}"', done: 'Done',
  keepSafe: 'Keep it like a password: whoever has it can read the architecture of this workspace. You can see it again here while it works.',
  mineTitle: 'My tokens', mineIntro: 'One token for each agent or machine, for up to 90 days. Only you can see it again, and it stops working if you leave this workspace.', by: ' · by {name}', byYou: ' · by you', blocked: 'refused', blockedTip: 'The person who made it no longer has access to this workspace, so agents using it are refused.', managers: 'Project managers see that this token exists and can revoke it.',
  title: 'Agent Access', intro: "Let coding agents follow this workspace's architecture.",
  details: 'An agent connects to ArchTime as an MCP server with a project token, or reads an AGENTS.md file generated from the confirmed diagram.',
  delete: 'Delete', deleteTitle: 'Delete "{name}" from the list?', deleteBody: 'It already no longer works. The audit log keeps that it existed.',
  deleted: '"{name}" was deleted.', deleteFailed: 'Could not delete the token.',
  clearInactive: 'Delete revoked and expired ({n})', clearTitle: 'Delete the revoked and expired tokens ({n})?', clearBody: 'Active tokens stay.',
  cleared: 'Tokens deleted: {n}.',
}, {
  loadFailed: 'Không tải được các token.', createFailed: 'Không tạo được token.', revoked: 'Đã thu hồi "{name}". Agent dùng token này sẽ bị từ chối từ giờ.', revokeFailed: 'Không thu hồi được token.',
  mdFailed: 'Không tạo được AGENTS.md.', mdIntro: 'Đặt tệp ở thư mục gốc của repository; tải lại sau khi sơ đồ thay đổi.',
  mdDetails: 'Tạo từ sơ đồ thành phần đã xác nhận: các thành phần và đường dẫn, các phụ thuộc được phép, quy tắc, quyết định thiết kế và quy ước commit.', download: 'Tải AGENTS.md',
  tokens: 'Token dự án', tokensIntro: 'Mỗi agent hoặc máy một token, dùng tối đa 90 ngày. Quản lý dự án xem lại được token của không gian làm việc và thu hồi được mọi token; token cá nhân chỉ chủ của nó xem lại được.',
  personalTag: 'cá nhân', personalBox: 'Cá nhân: chỉ tôi xem lại được',
  tokensDetails: 'Token cho phép agent đọc ngữ cảnh kiến trúc của không gian làm việc này: không bao giờ là mã nguồn, và không gì khác của ArchTime. Có thể thu hồi bất cứ lúc nào. ArchTime lưu token ở dạng mã hoá, và mỗi lần có người xem lại đều được ghi vào nhật ký kiểm toán.', newToken: 'Token mới', retry: 'Thử lại',
  noTokens: 'Chưa có token nào. Hãy tạo cho mỗi agent hoặc máy một token để có thể thu hồi riêng từng cái.', created: ' · tạo {date}', revokedOn: ' · thu hồi {date}', expires: ' · hết hạn {date}', lastUsed: ' · dùng lần cuối {date}',
  revokeTitle: 'Thu hồi "{name}"?', revokeBody: 'Agent dùng token này sẽ bị từ chối từ yêu cầu tiếp theo.', revoke: 'Thu hồi',
  show: 'Xem token', showFailed: 'Không xem được token.', noCopy: 'Token này được tạo trước khi có thể xem lại. Hãy tạo token mới cho agent rồi thu hồi token này.',
  connectTitle: 'Kết nối agent', connectIntro: 'ArchTime là một MCP server: thêm vào agent một lần, sau đó agent tự hỏi quy tắc kiến trúc trước khi sửa tệp hay bắt đầu task.',
  connectPick: 'Cấu hình bên dưới để atk_... thay cho token. Bấm Xem token ở một token phía trên để có cấu hình điền sẵn token và nút cài một chạm cho Cursor, VS Code.',
  howDetails: 'Trước khi sửa một tệp: tệp thuộc thành phần nào, được và không được phụ thuộc vào thành phần nào, các quyết định thiết kế liên quan và quy ước commit.',
  howTask: 'Trước khi bắt đầu một task: các thành phần mà commit của task đã đụng tới, và với mỗi thành phần: được và không được phụ thuộc vào thành phần nào (kèm quy tắc và lý do) và các quyết định thiết kế liên quan.',
  howOverview: 'Toàn bộ kiến trúc đã xác nhận, giống AGENTS.md.', toolsTitle: 'Các tool agent nhận được',
  newTitle: 'Token dự án mới', createToken: 'Tạo token', name: 'Tên', nameExtra: 'Ai dùng nó, vd. Claude Code trên laptop của tôi, hoặc pipeline CI.', expiresAfter: 'Hết hạn sau', days: '{n} ngày',
  createdTitle: 'Đã tạo token "{name}"', shownTitle: 'Token "{name}"', done: 'Xong',
  keepSafe: 'Giữ như mật khẩu: ai có token đều đọc được kiến trúc của không gian làm việc này. Bạn xem lại được ở đây khi token còn hiệu lực.',
  mineTitle: 'Token của tôi', mineIntro: 'Mỗi agent hoặc máy một token, dùng tối đa 90 ngày. Chỉ bạn xem lại được, và token ngừng hoạt động nếu bạn rời không gian làm việc này.', by: ' · của {name}', byYou: ' · của bạn', blocked: 'bị từ chối', blockedTip: 'Người tạo không còn quyền vào không gian làm việc này, nên agent dùng token bị từ chối.', managers: 'Quản lý dự án thấy được token này và có thể thu hồi.',
  title: 'Quyền truy cập của agent', intro: 'Cho các coding agent tuân theo kiến trúc của không gian làm việc này.',
  details: 'Agent kết nối với ArchTime như một MCP server bằng token dự án, hoặc đọc tệp AGENTS.md tạo từ sơ đồ đã xác nhận.',
  delete: 'Xoá', deleteTitle: 'Xoá "{name}" khỏi danh sách?', deleteBody: 'Token này đã không còn dùng được. Nhật ký kiểm toán vẫn ghi lại nó.',
  deleted: 'Đã xoá "{name}".', deleteFailed: 'Không xoá được token.',
  clearInactive: 'Xoá token đã thu hồi và hết hạn ({n})', clearTitle: 'Xoá các token đã thu hồi và hết hạn ({n})?', clearBody: 'Các token đang hoạt động được giữ lại.',
  cleared: 'Đã xoá {n} token.',
});
const day = (iso: string | null) => (iso ? formatDate(iso) : '—');

function Access({ project, manages }: { project: string; manages: boolean }) {
  const { message } = App.useApp();
  const [tokens, setTokens] = useState<AgentToken[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The token in the modal: just created, or shown again from the list. */
  const [shown, setShown] = useState<{ token: string; name: string; fresh: boolean } | null>(null);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [mdProblem, setMdProblem] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [form] = Form.useForm<{ name: string; expiresInDays: number; personal?: boolean }>();
  const m = useMessages(MSG);

  useEffect(() => {
    const controller = new AbortController();
    listTokens(project, controller.signal)
      .then(list => { setTokens(sortTokens(list)); setError(null); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(MSG, 'loadFailed')); });
    return () => controller.abort();
  }, [project, revision]);

  async function create(values: { name: string; expiresInDays: number; personal?: boolean }) {
    setSaving(true);
    try {
      const { token, record } = await createToken(project, values.name.trim(), values.expiresInDays, manages && values.personal);
      setTokens(list => sortTokens([record, ...(list ?? [])]));
      setCreating(false); form.resetFields();
      setShown({ token, name: record.name, fresh: true });
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('createFailed'));
    } finally { setSaving(false); }
  }

  async function reveal(token: AgentToken) {
    setRevealing(token.id);
    try {
      const { token: value, record } = await revealToken(project, token.id);
      setShown({ token: value, name: record.name, fresh: false });
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('showFailed'));
    } finally { setRevealing(null); }
  }

  async function revoke(token: AgentToken) {
    try {
      const revoked = await revokeToken(project, token.id);
      setTokens(list => sortTokens((list ?? []).map(t => (t.id === revoked.id ? revoked : t))));
      message.success(m('revoked', { name: token.name }));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('revokeFailed'));
    }
  }

  async function remove(token: AgentToken) {
    try {
      await deleteToken(project, token.id);
      setTokens(list => (list ?? []).filter(t => t.id !== token.id));
      message.success(m('deleted', { name: token.name }));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('deleteFailed'));
    }
  }

  async function clearInactive() {
    try {
      const n = await deleteInactiveTokens(project);
      setTokens(list => (list ?? []).filter(t => !isInactive(t)));
      message.success(m('cleared', { n }));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('deleteFailed'));
    }
  }

  const inactive = (tokens ?? []).filter(isInactive).length;

  async function download() {
    setDownloading(true);
    try {
      const { blob, filename } = await downloadAgentsMd(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setMdProblem(null);
    } catch (cause) {
      setMdProblem(cause instanceof Error ? cause.message : m('mdFailed'));
    } finally { setDownloading(false); }
  }

  return <div className="space-y-5">
    <section className={`${panel} space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h3 className="text-lg font-semibold">AGENTS.md</h3>
          <p className="text-sm text-[var(--at-muted)] mt-1">{m('mdIntro')}</p>
          <Details className="mt-2"><p>{m('mdDetails')}</p></Details>
        </div>
        <Button type="primary" icon={<Download size={14} />} loading={downloading} onClick={download}>{m('download')}</Button>
      </div>
      {mdProblem && <Alert type="warning" showIcon title={mdProblem} />}
    </section>

    <section className={`${panel} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h3 className="text-lg font-semibold">{m(manages ? 'tokens' : 'mineTitle')}</h3>
          <p className="text-sm text-[var(--at-muted)] mt-1">{m(manages ? 'tokensIntro' : 'mineIntro')}</p>
          <Details className="mt-2"><p>{m('tokensDetails')}{manages ? '' : ` ${m('managers')}`}</p></Details>
        </div>
        <div className="flex flex-wrap gap-2">
          {manages && inactive > 0 && <Popconfirm title={m('clearTitle', { n: inactive })} description={m('clearBody')} okText={m('delete')} okButtonProps={{ danger: true }} onConfirm={clearInactive}>
            <Button icon={<Trash2 size={14} />}>{m('clearInactive', { n: inactive })}</Button>
          </Popconfirm>}
          <Button icon={<Plus size={14} />} onClick={() => { form.setFieldsValue({ name: '', expiresInDays: DEFAULT_EXPIRY, personal: false }); setCreating(true); }}>{m('newToken')}</Button>
        </div>
      </div>
      {error && <Alert type="error" showIcon title={error} action={<Button size="small" onClick={() => setRevision(v => v + 1)}>{m('retry')}</Button>} />}
      {tokens === null && !error
        ? <div className="py-8 flex justify-center"><Spin /></div>
        : tokens && !tokens.length
          ? <Empty description={m('noTokens')} />
          : tokens && <ul className="divide-y divide-[var(--at-line)]" aria-label={m('tokens')}>
            {tokens.map(t => <li key={t.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm break-words"><KeyRound size={13} className="inline mr-1 align-[-2px]" aria-hidden="true" />{t.name} <Tag color={STATUS_LABEL[t.status].color}>{translateOr(`agentStatus.${t.status}`, STATUS_LABEL[t.status].label)}</Tag>{manages && t.personal && <Tag className="ml-1">{m('personalTag')}</Tag>}{t.status === 'active' && t.blockedReason && <Tooltip title={m('blockedTip')}><Tag color="red" className="ml-1">{m('blocked')}</Tag></Tooltip>}</p>
                <p className="text-xs text-[var(--at-muted)] mt-1"><code>{t.prefix}…</code>{manages && t.mine ? m('byYou') : manages && t.ownerName ? m('by', { name: t.ownerName }) : ''}{m('created', { date: day(t.createdAt) })}{t.status === 'revoked' ? m('revokedOn', { date: day(t.revokedAt) }) : m('expires', { date: day(t.expiresAt) })}{m('lastUsed', { date: day(t.lastUsedAt) })}</p>
              </div>
              {t.status === 'active' && <div className="flex flex-wrap gap-2">
                {!mayReveal(t) ? null : t.revealable
                  ? <Button size="small" icon={<Eye size={13} aria-hidden="true" />} loading={revealing === t.id} onClick={() => void reveal(t)}>{m('show')}</Button>
                  : <Tooltip title={m('noCopy')}><span><Button size="small" disabled icon={<Eye size={13} aria-hidden="true" />}>{m('show')}</Button></span></Tooltip>}
                <Popconfirm title={m('revokeTitle', { name: t.name })} description={m('revokeBody')} okText={m('revoke')} okButtonProps={{ danger: true }} onConfirm={() => revoke(t)}>
                  <Button size="small" danger>{m('revoke')}</Button>
                </Popconfirm>
              </div>}
              {isInactive(t) && <Popconfirm title={m('deleteTitle', { name: t.name })} description={m('deleteBody')} okText={m('delete')} okButtonProps={{ danger: true }} onConfirm={() => remove(t)}>
                <Button size="small" icon={<Trash2 size={13} aria-hidden="true" />}>{m('delete')}</Button>
              </Popconfirm>}
            </li>)}
          </ul>}
    </section>

    <section className={`${panel} space-y-2`}>
      <h3 className="text-lg font-semibold">{m('connectTitle')}</h3>
      <p className="text-sm text-[var(--at-muted)] !mb-0">{m('connectIntro')}</p>
      <Details>
        <p className="font-medium">{m('toolsTitle')}</p>
        <ul className="space-y-1">
          <li><code>get_file_context</code>: {m('howDetails')}</li>
          <li><code>get_task_context</code>: {m('howTask')}</li>
          <li><code>get_architecture_overview</code>: {m('howOverview')}</li>
        </ul>
      </Details>
      <p className="text-xs text-[var(--at-muted)] !mb-0">{m('connectPick')}</p>
      <div className="pt-2"><AgentConnectGuide /></div>
    </section>

    <Modal title={m('newTitle')} open={creating} okText={m('createToken')} confirmLoading={saving} onOk={() => form.submit()} onCancel={() => setCreating(false)}>
      <Form form={form} layout="vertical" onFinish={create} initialValues={{ expiresInDays: DEFAULT_EXPIRY }}>
        <Form.Item name="name" label={m('name')} extra={m('nameExtra')} rules={[{ required: true, whitespace: true, max: 80 }]}><Input maxLength={80} /></Form.Item>
        <Form.Item name="expiresInDays" label={m('expiresAfter')}><Select options={EXPIRY_CHOICES.map(d => ({ value: d, label: m('days', { n: d }) }))} /></Form.Item>
        {manages && <Form.Item name="personal" valuePropName="checked"><Checkbox>{m('personalBox')}</Checkbox></Form.Item>}
      </Form>
    </Modal>

    <Modal title={shown?.fresh ? m('createdTitle', { name: shown.name }) : m('shownTitle', { name: shown?.name ?? '' })} open={shown !== null} destroyOnHidden width={760}
      onCancel={() => setShown(null)} footer={<Button type="primary" onClick={() => setShown(null)}>{m('done')}</Button>}>
      <Alert type="info" showIcon title={m('keepSafe')} className="!mb-3" />
      <Typography.Paragraph copyable={{ text: shown?.token ?? '' }}><code className="break-all">{shown?.token}</code></Typography.Paragraph>
      {shown && <div className="mt-4 pt-4 border-t border-[var(--at-line)] space-y-2">
        <p className="text-sm font-medium !mb-0">{m('connectTitle')}</p>
        <AgentConnectGuide token={shown.token} />
      </div>}
    </Modal>
  </div>;
}

export default function AgentAccess() {
  const m = useMessages(MSG);
  return <WorkspacePage scope="readable" title={m('title')} description={m('intro')}
    details={<p>{m('details')}</p>}>
    {(project, _dirty, manages) => <Access key={project} project={project} manages={manages} />}
  </WorkspacePage>;
}
