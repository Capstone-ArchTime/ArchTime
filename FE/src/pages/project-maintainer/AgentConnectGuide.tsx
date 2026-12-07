import { useState } from 'react';
import { App, Button, Segmented } from 'antd';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { AGENT_CLIENTS, mcpSetup, mcpUrl, TOKEN_PLACEHOLDER } from '@/features/agent-access';
import type { AgentClient } from '@/features/agent-access';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  agent: 'Agent', other: 'Other',
  claudeIntro: 'Run this once in a terminal, in the folder of the repository:',
  claudeCheck: 'Then type /mcp in Claude Code: archtime should show as connected.',
  installCursor: 'Add to Cursor', installVscode: 'Add to VS Code',
  needsToken: 'Show a token first to get the one-click button.',
  cursorConfig: 'Or paste into {file}:',
  vscodeConfig: 'Or add {file} to the repository. It can be committed: VS Code asks each person for the token and keeps it in its secret storage.',
  otherIntro: 'Any agent that speaks MCP over HTTP can connect with this address and header.',
  url: 'Server address', header: 'Header', otherConfig: 'Most agents take it in this form:',
  placeholder: 'Put your token in place of {placeholder} above.',
  tryAsk: 'Then ask the agent, for example: "Before changing src/orders/cart.ts, ask ArchTime which components it may depend on."',
  copy: 'Copy', copied: 'Copied', copyFailed: 'Could not copy: select the text and copy it by hand.',
}, {
  agent: 'Agent', other: 'Khác',
  claudeIntro: 'Chạy một lần trong terminal, ở thư mục của repository:',
  claudeCheck: 'Sau đó gõ /mcp trong Claude Code: archtime phải ở trạng thái connected.',
  installCursor: 'Thêm vào Cursor', installVscode: 'Thêm vào VS Code',
  needsToken: 'Bấm Xem token trước để có nút cài một chạm.',
  cursorConfig: 'Hoặc dán vào {file}:',
  vscodeConfig: 'Hoặc thêm {file} vào repository. Có thể commit tệp này: VS Code hỏi token của từng người và cất trong kho bí mật của nó.',
  otherIntro: 'Agent nào hỗ trợ MCP qua HTTP cũng kết nối được bằng địa chỉ và header này.',
  url: 'Địa chỉ server', header: 'Header', otherConfig: 'Phần lớn agent nhận cấu hình dạng này:',
  placeholder: 'Thay {placeholder} ở trên bằng token của bạn.',
  tryAsk: 'Sau đó hỏi agent, ví dụ: "Trước khi sửa src/orders/cart.ts, hãy hỏi ArchTime xem nó được phụ thuộc vào thành phần nào."',
  copy: 'Sao chép', copied: 'Đã sao chép', copyFailed: 'Không sao chép được: hãy bôi đen rồi tự sao chép.',
});

const NAMES: Record<Exclude<AgentClient, 'other'>, string> = { 'claude-code': 'Claude Code', cursor: 'Cursor', vscode: 'VS Code' };

/** Text to copy as it is: a command or a configuration, with a copy button over it. */
function CopyBlock({ text, label }: { text: string; label: string }) {
  const m = useMessages(MSG);
  const { message } = App.useApp();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      message.error(m('copyFailed'));
    }
  }
  return <div className="relative">
    <Button size="small" icon={copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} onClick={() => void copy()} className="!absolute top-2 right-2 z-[1]">
      {copied ? m('copied') : m('copy')}
    </Button>
    <pre className="text-xs whitespace-pre overflow-x-auto bg-[var(--at-panel-2)] border border-[var(--at-line)] p-3 pt-11 !m-0" aria-label={label}>{text}</pre>
  </div>;
}

/**
 * How to add this ArchTime to a coding agent as an MCP server: one command for Claude Code, a one-click link and a
 * configuration for Cursor and VS Code, the address and header for any other agent. With a token, it is filled in.
 */
export default function AgentConnectGuide({ token = null }: { token?: string | null }) {
  const m = useMessages(MSG);
  const [client, setClient] = useState<AgentClient>('claude-code');
  const url = mcpUrl();
  const setup = mcpSetup(client, { url, token });
  const install = client === 'cursor' ? m('installCursor') : m('installVscode');

  return <div className="space-y-3">
    <Segmented<AgentClient> value={client} onChange={setClient} aria-label={m('agent')}
      options={AGENT_CLIENTS.map(c => ({ value: c, label: c === 'other' ? m('other') : NAMES[c] }))} />

    {client === 'claude-code' && setup.command && <div className="space-y-2">
      <p className="text-sm !mb-0">{m('claudeIntro')}</p>
      <CopyBlock text={setup.command} label="Claude Code" />
      <p className="text-xs text-[var(--at-muted)] !mb-0">{m('claudeCheck')}</p>
    </div>}

    {(client === 'cursor' || client === 'vscode') && <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {setup.installLink
          ? <Button type="primary" href={setup.installLink} icon={<ExternalLink size={14} aria-hidden="true" />}>{install}</Button>
          : <><Button type="primary" disabled icon={<ExternalLink size={14} aria-hidden="true" />}>{install}</Button><span className="text-xs text-[var(--at-muted)]">{m('needsToken')}</span></>}
      </div>
      {setup.config && <>
        <p className="text-sm !mb-0">{client === 'cursor' ? m('cursorConfig', { file: setup.config.file }) : m('vscodeConfig', { file: setup.config.file })}</p>
        <CopyBlock text={setup.config.json} label={setup.config.file} />
      </>}
    </div>}

    {client === 'other' && <div className="space-y-2">
      <p className="text-sm !mb-0">{m('otherIntro')}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm !mb-0">
        <dt className="text-[var(--at-muted)]">{m('url')}</dt><dd className="!m-0 break-all"><code>{url}</code></dd>
        <dt className="text-[var(--at-muted)]">{m('header')}</dt><dd className="!m-0 break-all"><code>Authorization: Bearer {token || TOKEN_PLACEHOLDER}</code></dd>
      </dl>
      {setup.config && <>
        <p className="text-sm !mb-0">{m('otherConfig')}</p>
        <CopyBlock text={setup.config.json} label={setup.config.file} />
      </>}
    </div>}

    {!token && client !== 'vscode' && <p className="text-xs text-[var(--at-muted)] !mb-0">{m('placeholder', { placeholder: TOKEN_PLACEHOLDER })}</p>}
    <p className="text-xs text-[var(--at-muted)] !mb-0">{m('tryAsk')}</p>
  </div>;
}
