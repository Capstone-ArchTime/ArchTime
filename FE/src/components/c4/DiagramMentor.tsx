import { createPortal } from 'react-dom';
import { useMentorPanel } from '@/features/ask-ai-context';
import { useEffect, useRef, useState } from 'react';
import { projectHref } from '@/features/project-routes';
import { Alert, Button, Checkbox, Input, Spin, Tag } from 'antd';
import { MessageCircleQuestionMark, ArrowUpRight, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiC4Source } from '@/features/c4/source';
import { litAnswer, localSelection, openDiagram, selectionFor, type Answer, type Intent, type MentorScope } from '@/features/c4/mentor';
import type { DiagramLayout } from '@/features/c4/layout';
import type { C4LevelKind } from '@/features/c4/palette';
import type { C4Selection, Lit } from './C4Diagram';

interface Props {
  scope:MentorScope; vi:boolean; level:C4LevelKind; selected:C4Selection; layout:DiagramLayout;
  focus:(hit:NonNullable<C4Selection>)=>void; light:(lit:Lit|null)=>void; lit:boolean;
}
export function DiagramMentor({scope,vi,level,selected,layout,focus,light,lit}:Props) {
  const panel = useMentorPanel();
  const register = panel?.addEvidence;
  useEffect(() => register?.(), [register]);
  const slot = panel?.slot;

  const [question,setQuestion] = useState('');
  const [ai,setAI] = useState(false);
  const [reply,setReply] = useState<Answer>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const active = useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  const { project,snapshotId,container,component,entry,baseId } = scope;
  const unsupported = level==='flows' && selected?.id.startsWith('ui-');
  const selection = unsupported ? undefined : selectionFor(scope,selected);
  const ask = async (intent:Intent) => {
    if (busy || !apiC4Source.askDiagram) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setReply(undefined); setError(''); light(null);
    try {
      const result = await apiC4Source.askDiagram(project,{
        level, snapshotId, container, component, entry, baseId, vi, selection, intent,
        ai: panel?.access==='yes' && intent==='question' && ai, question: intent==='question' ? question.trim() : undefined,
      },controller.signal);
      if (controller.signal.aborted) return;
      if (result.status !== 'ready') throw new Error(result.status==='error'?result.message:result.status);
      if (result.data.snapshotId!==snapshotId || result.data.baseId!==baseId) throw new Error('Snapshot mismatch');
      setReply(result.data);
    } catch(e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'error');
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };
  const marked = reply && litAnswer(scope,layout,reply);
  const target = selected?.type==='node' ? layout.nodes.find(n=>n.id===selected.id)?.text.title
    : selected && layout.edges.find(e=>e.id===selected.id)?.text;
  const explain = selection?.type==='edge' ? (vi?'Giải thích quan hệ':'Explain relationship') :
    level==='flows' ? (vi?'Giải thích luồng':'Explain flow') :
    selection ? (vi?'Giải thích mục này':'Explain selection') : (vi?'Tổng quan sơ đồ':'Explain diagram');
  return <>
    <Button size="small" icon={<MessageCircleQuestionMark size={14}/>} onClick={()=>panel?.showEvidence()}>{vi?'Bằng chứng sơ đồ':'Diagram evidence'}</Button>
    {lit && <Button size="small" onClick={()=>light(null)}>{vi?'Bỏ tô sáng':'Clear highlight'}</Button>}
    {slot && createPortal(
      <div className="space-y-4 text-sm">
        <p className="break-words font-semibold">{level} · {target || (vi?'Toàn sơ đồ':'Whole diagram')}</p>
        {unsupported && <Alert type="info" message={vi?'Chỉ phân tích phần server từ endpoint.':'Only the server trace from the endpoint is available.'}/>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={()=>ask('explain')}>{explain}</Button>
          {selection?.type==='node' && <>
            <Button disabled={busy} onClick={()=>ask('dependencies')}>{vi?'Phụ thuộc':'Dependencies'}</Button>
            <Button disabled={busy} onClick={()=>ask('impact')}>{vi?'Có thể chịu ảnh hưởng':'Potential impact'}</Button>
          </>}
          {baseId && <Button disabled={busy} onClick={()=>ask('changes')}>{vi?'Xem thay đổi':'Explain changes'}</Button>}
          <Link className="text-[var(--at-link)]" to={projectHref(project,'/compare',new URLSearchParams({view:'c4',target:snapshotId,container:container??'',...(baseId?{base:baseId}:{})}))}>
            {vi?'Mở so sánh':'Open Compare'}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>
        </div>
        <Input value={question} maxLength={1024} onChange={e=>setQuestion(e.target.value)}
          placeholder={vi?'Hỏi về tệp, route, thành phần…':'Ask about a file, route, component…'}/>
        <Checkbox disabled={panel?.access!=='yes'} checked={ai} onChange={e=>setAI(e.target.checked)}>{vi?'Dùng AI chọn bằng chứng':'Use AI to select evidence'}</Checkbox>
        <p className="text-xs text-[var(--at-muted)]">{ai
          ? (vi?'Gửi câu hỏi và mô tả sơ đồ tới mô hình đã cấu hình, có thể ở bên ngoài và tính phí.':'Sends the question and diagram descriptions to the configured model, which may be external and incur charges.')
          : (vi?'Tìm từ khóa và đọc bằng chứng, không gọi AI.':'Keyword search and evidence lookup, no AI call.')}</p>
        <Button type="primary" disabled={!question.trim() || busy} onClick={()=>ask('question')}>{ai?(vi?'Hỏi AI':'Ask AI'):(vi?'Tìm bằng chứng':'Find evidence')}</Button>
        {busy && <Spin size="small"/>}
        {error && <Alert type="warning" showIcon message={error}/>}
        {reply && <>
          <div className="whitespace-pre-wrap break-words rounded-lg bg-[var(--at-panel)] p-3 leading-6">{reply.answer}</div>
          {reply.model && <Tag>{reply.model}</Tag>}
          {marked && <Button onClick={()=>{ light(marked); panel?.stepAside(); }}>{vi?'Tô sáng trên sơ đồ':'Highlight in diagram'}</Button>}
          {reply.limitations.map(note=><p className="text-xs text-[var(--at-muted)]" key={note}>{note}</p>)}
          {reply.citations.map((r,i)=>{
            const hit = localSelection(scope,layout,r);
            const file = r.file && scope.sourceLink?.(r.file,r.line,r.snapshotId);
            const drill = openDiagram(scope,r,'OPEN_COMPONENT'), flow = openDiagram(scope,r,'OPEN_FLOW');
            return <div key={i} className="space-y-1 break-all border-t border-[var(--at-line)] pt-2 text-xs">
              <strong>[{i+1}] {r.hash.slice(0,10)} · {r.basis}</strong>
              {r.file && <p>{r.file}{r.line?' · L'+r.line:''}</p>}
              <div className="flex flex-wrap items-center gap-2 text-[var(--at-link)]">
                {hit ? <Button size="small" onClick={()=>{ focus(hit); panel?.stepAside(); }}>{vi?'Xem trên sơ đồ':'Locate'}</Button>
                  : <span>{vi?'Ngoài vùng đang hiển thị':'Outside current view'}</span>}
                {file && <a href={file} target="_blank" rel="noreferrer">{vi?'Mã nguồn':'Source'}<ExternalLink size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></a>}
                {drill && <Link to={drill}>{r.component?(vi?'Tệp':'Files'):'C3'}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>}
                {flow && <Link to={flow}>Flow · {r.route}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>}
              </div>
            </div>;
          })}
        </>}
      </div>
    ,slot)}
  </>;
}
