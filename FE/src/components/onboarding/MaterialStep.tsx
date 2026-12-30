import { useRef, useState } from 'react';
import { App, Button, Input, Segmented, Tag } from 'antd';
import { BookOpen, Download, ExternalLink, FileText, Upload } from 'lucide-react';
import { downloadMaterial, uploadMaterial } from '@/features/onboarding-api';
import type { Material } from '@/features/onboarding-api';
import { readerStore } from '@/features/reader-store';
import type { ReaderDocument } from '@/features/reader-store';
import { MATERIAL_ACCEPT, checkFile, fileSize, linkType, materialHost, safeMaterialUrl } from '@/features/learning-materials';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  from: 'Where the document is', link: 'Link', upload: 'Upload a file', url: 'Link to the document', urlHint: 'https only. People open it with their own access to that site: check that newcomers have it.',
  name: 'Name shown to the learner', namePlaceholder: 'For example: Billing onboarding slides', choose: 'Choose a PDF, DOCX or PPTX', replace: 'Replace the file', limit: 'Up to 10 MB. Only people of this workspace can download it.',
  badType: 'Only PDF, DOCX and PPTX files can be uploaded.', tooLarge: 'The file is larger than 10 MB.', empty: 'The file is empty.', uploadFailed: 'Could not upload the file.', uploaded: '{name} uploaded.',
  read: 'Read here', open: 'Open on {host}', download: 'Download', downloadFailed: 'Could not download the file.', broken: 'This step has no document that can be opened. Tell your mentor.', leaves: 'Opens in a new tab, outside ArchTime.',
}, {
  from: 'Tài liệu nằm ở đâu', link: 'Liên kết', upload: 'Tải tệp lên', url: 'Liên kết tới tài liệu', urlHint: 'Chỉ nhận https. Người học mở bằng quyền của chính họ trên trang đó: hãy kiểm tra người mới có quyền xem.',
  name: 'Tên hiện cho người học', namePlaceholder: 'Ví dụ: Slide giới thiệu phần thanh toán', choose: 'Chọn tệp PDF, DOCX hoặc PPTX', replace: 'Thay tệp', limit: 'Tối đa 10 MB. Chỉ người trong không gian làm việc này tải được.',
  badType: 'Chỉ tải lên được tệp PDF, DOCX và PPTX.', tooLarge: 'Tệp lớn hơn 10 MB.', empty: 'Tệp rỗng.', uploadFailed: 'Không tải tệp lên được.', uploaded: 'Đã tải lên {name}.',
  read: 'Đọc tại đây', open: 'Mở trên {host}', download: 'Tải xuống', downloadFailed: 'Không tải được tệp.', broken: 'Bước này chưa có tài liệu nào mở được. Hãy báo cho mentor.', leaves: 'Mở trong thẻ mới, bên ngoài ArchTime.',
});

/** The document of a step, for the mentor writing it: a link, or a file uploaded to the workspace. */
export function MaterialEditor({ projectId, value, error, onChange }: { projectId: string; value: Material; error?: string; onChange: (next: Material) => void }) {
  const m = useMessages(MSG);
  const { message } = App.useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function send(file: File | undefined) {
    if (!file) return;
    const checked = checkFile(file);
    if ('problem' in checked) { message.error(m(({ type: 'badType', size: 'tooLarge', empty: 'empty' } as const)[checked.problem])); return; }
    setBusy(true);
    try {
      const uploaded = await uploadMaterial(projectId, file, checked.mime);
      onChange({ ...uploaded, source: 'upload', name: uploaded.name || file.name });
      message.success(m('uploaded', { name: file.name }));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('uploadFailed'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return <div className="space-y-2">
    <Segmented aria-label={m('from')} value={value.source} disabled={busy} options={[{ value: 'link', label: m('link') }, { value: 'upload', label: m('upload') }]}
      onChange={source => onChange(source === 'link' ? { source: 'link', url: '', name: '', type: 'link' } : { source: 'upload', name: '', type: 'pdf' })} />
    {value.source === 'link' ? <>
      <Input type="url" aria-label={m('url')} placeholder="https://" maxLength={2000} value={value.url ?? ''} status={error ? 'error' : undefined} onChange={e => onChange({ ...value, url: e.target.value, type: linkType(e.target.value) })} />
      <Input aria-label={m('name')} placeholder={m('namePlaceholder')} maxLength={120} value={value.name} onChange={e => onChange({ ...value, name: e.target.value })} />
      <p className="text-xs text-[var(--at-muted)]">{m('urlHint')}</p>
    </> : <>
      <input ref={input} type="file" accept={MATERIAL_ACCEPT} className="hidden" aria-label={m('choose')} onChange={e => void send(e.target.files?.[0])} />
      <div className="flex flex-wrap items-center gap-2">
        {value.fileId && <span className="inline-flex items-center gap-2 text-sm"><FileText size={14} aria-hidden="true" />{value.name}<span className="text-xs text-[var(--at-muted)]">{fileSize(value.size)}</span></span>}
        <Button icon={<Upload size={14} />} loading={busy} onClick={() => input.current?.click()}>{m(value.fileId ? 'replace' : 'choose')}</Button>
      </div>
      <p className="text-xs text-[var(--at-muted)]">{m('limit')}</p>
    </>}
    {error && <p role="alert" className="text-xs text-[var(--at-danger)]">{error}</p>}
  </div>;
}

/** The document of a step, for the learner. An uploaded one is read here, beside the AI mentor. A link names the site it leads to before it is opened. */
export function MaterialView({ projectId, material, siblings, pathId }: { projectId: string; material: Material | undefined; siblings?: readonly ReaderDocument[]; pathId?: string }) {
  const m = useMessages(MSG);
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const url = material?.source === 'link' ? safeMaterialUrl(material.url) : null;
  if (!material || (material.source === 'link' ? !url : !material.fileId)) return <p className="text-sm text-[var(--at-muted)]">{m('broken')}</p>;

  async function download() {
    setBusy(true);
    try {
      const { blob, filename } = await downloadMaterial(projectId, material!.fileId!);
      const href = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = href; a.download = filename ?? material!.name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 30_000);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('downloadFailed'));
    } finally { setBusy(false); }
  }

  const { fileId, name, type, size } = material;
  const read = type !== 'link' && fileId ? () => readerStore.open({ projectId, document: { fileId, name, type, ...(size ? { size } : {}) }, siblings, pathId }) : null;

  return <div className="flex flex-wrap items-center gap-3">
    <FileText size={18} aria-hidden="true" className="text-[var(--at-link)]" />
    <span className="min-w-0 break-words font-medium">{material.name || materialHost(material.url)}</span>
    {material.type !== 'link' && <Tag>{material.type.toUpperCase()}</Tag>}
    {url
      ? <a href={url} target="_blank" rel="noreferrer noopener" title={m('leaves')} className="inline-flex items-center gap-1 text-sm text-[var(--at-link)] hover:underline">{m('open', { host: materialHost(url) })}<ExternalLink size={13} aria-hidden="true" /></a>
      : <><span className="text-xs text-[var(--at-muted)]">{fileSize(material.size)}</span>{read && <Button size="small" type="primary" icon={<BookOpen size={13} />} onClick={read}>{m('read')}</Button>}<Button size="small" icon={<Download size={13} />} loading={busy} onClick={() => void download()}>{m('download')}</Button></>}
  </div>;
}
