import { useState } from 'react';
import { Button, Input, Tag } from 'antd';
import { ArrowUpRight, Search, ExternalLink } from 'lucide-react';
import { describe, kinds, signalTitle, type Responsibility, type ResponsibilitySignal } from '@/features/c4/responsibility';
import type { SourceLink } from './C4Inspector';

interface Props {
  profile: Responsibility;
  vi: boolean;
  link?: SourceLink;
  nameOf: (id: string) => string;
  open: (item: ResponsibilitySignal) => void;
}

export default function C4Responsibility({ profile:p, vi, link, nameOf, open }: Props) {
  const [query,setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const why = {
    corroborated: vi?'Nhiều loại bằng chứng cùng nhắc đến một chủ đề.':'Different evidence types point to a common topic.',
    single: vi?'Chưa có chủ đề chung được nhiều loại bằng chứng xác nhận.':'No shared topic established across evidence types.',
    limited: vi?'Nguồn phân tích chưa đầy đủ hoặc cách nhóm đã cũ.':'The analysis is partial or the grouping is stale.',
    unknown: vi?'Chỉ dựa vào tên tệp hay import thì chưa đủ để kết luận.':'File names and imports alone are insufficient.',
  };
  return <div className="space-y-4 text-xs">
    <section className="rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] p-3">
      <div className="mb-2 flex flex-wrap items-center gap-1">
        <Tag color={p.basis==='UNKNOWN'?'default':'blue'}>{p.basis}</Tag>
        <span className="text-[var(--at-muted)]">{p.evidenceFiles}/{p.members} {vi?'tệp có bằng chứng':'files with evidence'}</span>
      </div>
      <ul className="space-y-1.5 leading-relaxed text-[var(--at-text-strong)]">
        {describe(p,vi).map(row=><li key={row} className="break-words">{row}</li>)}
      </ul>
      {!!p.topics.length && <div className="mt-2 flex flex-wrap gap-1">{p.topics.map(word=>
        <button className="rounded-md bg-[var(--at-panel-2)] hover:bg-[var(--at-hover)] px-2 py-1 text-[var(--at-link)]" onClick={()=>setQuery(word===query?'':word)} key={word}>{word}</button>)}</div>}
      <p className="mt-2 leading-relaxed text-[var(--at-muted)]">{why[p.support]} {p.mixed && (vi?'Có nhiều chủ đề riêng. Nên kiểm tra lại ranh giới nhóm.':'Multiple topics detected. Review the grouping.')}</p>
    </section>
    {(!!p.usedBy.length || !!p.dependsOn.length) && <section className="space-y-1 leading-relaxed">
      {!!p.usedBy.length && <p><b>{vi?'Được import bởi':'Imported by'}</b> · {p.usedBy.map(nameOf).join(', ')}</p>}
      {!!p.dependsOn.length && <p><b>{vi?'Import mã từ':'Imports from'}</b> · {p.dependsOn.map(nameOf).join(', ')}</p>}
    </section>}
    <p className="leading-relaxed text-[var(--at-muted)]">{vi?'Bằng chứng tĩnh trong các tệp thành viên. Nơi khai báo API có thể khác nơi xử lý. Một lời gọi trong mã chưa chứng minh nó đã chạy.':'Static evidence in member files. Routes may be implemented elsewhere. A call site does not establish execution.'}</p>
    <Input size="small" allowClear value={query} prefix={<Search size={13}/>} onChange={e=>setQuery(e.target.value)} placeholder={vi?'Lọc bằng chứng':'Filter evidence'} />
    {kinds.map(k=>{
      const rows=p.signals.filter(s=>s.kind===k && [s.name,s.file,s.detail,signalTitle(k,vi)].join(' ').toLowerCase().includes(search));
      if(!rows.length) return null;
      return <details key={k+search} open={!!search || undefined} className="border-b border-[var(--at-line)] pb-2">
        <summary className="cursor-pointer font-medium">{signalTitle(k,vi)} · {rows.length===p.totals[k]?rows.length:rows.length+'/'+p.totals[k]}</summary>
        <ul className="mt-2 space-y-2">
          {rows.map((s,i)=>{
            const href=link?.(s.file,s.line);
            return <li key={i} className="rounded-lg border border-[var(--at-line)] bg-[var(--at-panel-2)] p-2">
              <div className="break-words font-medium text-[var(--at-text-strong)]">{s.name}</div>
              {s.detail && <p className="mt-1 break-words">{s.detail}</p>}
              <p className="my-1 break-all font-mono at-caption text-[var(--at-muted)]">
                {href?<a className="text-[var(--at-link)]" href={href} target="_blank" rel="noopener noreferrer">{s.file}:{s.line}<ExternalLink size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></a>:s.file+':'+s.line}
              </p>
              {(s.entry || s.screen) && <Button type="link" size="small" className="!px-0" icon={<ArrowUpRight size={13}/>} onClick={()=>open(s)}>
                {s.entry?(vi?'Mở luồng':'Open flow'):(vi?'Mở màn hình':'Open screen')}</Button>}
            </li>;
          })}
        </ul>
      </details>;
    })}
    {Object.entries(p.totals).some(([k,total])=>p.signals.filter(s=>s.kind===k).length<total) &&
      <p className="text-[var(--at-muted)]">{vi?'Hiển thị mẫu đại diện. Mẫu số là tổng trước khi rút gọn.':'Representative examples shown. Denominators include all sites before sampling.'}</p>}
  </div>;
}
