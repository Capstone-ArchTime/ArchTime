import { useState } from 'react';
import { Alert, App, Input, Modal } from 'antd';
import { ApiError } from '@/api/client';
import { REPOSITORY_TOKEN_MAX, isTokenForm, replaceRepositoryToken } from '@/features/repository-token';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'Git token of {name}', save: 'Check and save', label: 'New access token',
  intro: 'ArchTime tries the new token on this repository first. If that fails, the saved token stays as it is.',
  extra: 'It needs to read this repository only. It is never shown again after it is sent.',
  form: 'Enter the token as the Git host shows it: 8 to 500 characters without spaces.', saved: 'The token works and was saved.', failed: 'Could not save the token. The saved one was not changed.',
  next: 'If a scan or mining failed before, start it again.',
}, {
  title: 'Token Git của {name}', save: 'Kiểm tra và lưu', label: 'Token truy cập mới',
  intro: 'ArchTime thử token mới trên đúng repository này trước. Nếu không được, token đã lưu vẫn giữ nguyên.',
  extra: 'Token chỉ cần quyền đọc repository này. Sau khi gửi, token không bao giờ được hiện lại.',
  form: 'Nhập token đúng như máy chủ Git hiển thị: 8 đến 500 ký tự, không có khoảng trắng.', saved: 'Token dùng được và đã được lưu.', failed: 'Không lưu được token. Token đã lưu không thay đổi.',
  next: 'Nếu trước đó quét hoặc mining bị lỗi, hãy chạy lại.',
});

/** The owner of a private personal workspace gives its Git token again. What is typed lives in this box only, until it is sent. */
export default function RepositoryTokenModal({ project, onClose, onSaved }: { project: { id: string; name: string }; onClose: () => void; onSaved?: () => void }) {
  const { message } = App.useApp();
  const m = useMessages(MSG);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function save() {
    if (busy) return;
    if (!isTokenForm(token)) { setProblem(m('form')); return; }
    const sent = token;
    setToken(''); setProblem(''); setBusy(true);
    try {
      await replaceRepositoryToken(project.id, sent);
      message.success(`${m('saved')} ${m('next')}`);
      onSaved?.();
      onClose();
    } catch (cause) {
      const why = cause instanceof Error ? cause.message : '';
      // Too many tries: the server says how long to wait, not what became of the token.
      setProblem(cause instanceof ApiError && cause.status === 429 ? `${m('failed')} ${why}` : why || m('failed'));
    } finally { setBusy(false); }
  }

  return <Modal title={m('title', { name: project.name })} open onCancel={() => { if (!busy) onClose(); }} onOk={() => void save()} okText={m('save')} confirmLoading={busy} cancelButtonProps={{ disabled: busy }}
    okButtonProps={{ disabled: !token.trim() }} destroyOnHidden>
    <form className="space-y-3" autoComplete="off" onSubmit={e => { e.preventDefault(); void save(); }}>
      <p className="text-sm text-[var(--at-muted)]">{m('intro')}</p>
      <label className="block text-sm" htmlFor="repository-token">{m('label')}</label>
      <Input.Password id="repository-token" value={token} onChange={e => { setToken(e.target.value); setProblem(''); }} maxLength={REPOSITORY_TOKEN_MAX} disabled={busy}
        autoComplete="new-password" spellCheck={false} autoFocus status={problem ? 'error' : undefined} aria-describedby="repository-token-help" />
      <p id="repository-token-help" className="text-xs text-[var(--at-muted)]">{m('extra')}</p>
      {problem && <Alert type="error" showIcon title={problem} />}
    </form>
  </Modal>;
}
