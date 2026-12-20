import { Button, Select } from 'antd';
import type { C4Relationship, ComponentView, ContainerView, RelationshipEvidence, SourceRef } from '@/features/c4/types';
import type { SourceLink } from './C4Inspector';
import type { C4Place } from './C4Explorer';
import { entryLocator } from '@/features/c4/flow';

import { firstStep, matchedSteps } from '@/features/c4/journey';

type Props = {
  vi:boolean; view:ContainerView; rel:C4Relationship; items:RelationshipEvidence[]; selected?:string;
  from?:ComponentView; to?:ComponentView; loading:boolean; link?:SourceLink; flow:boolean;
  select:(id:string)=>void; go:(p:C4Place)=>void;
};

export function Journey({vi,view,rel,items,selected,from,to,loading,link,flow,select,go}:Props) {
  const rows = matchedSteps(items);
  const item=rows.find(x=>x.id===selected)??firstStep(rows);
  if(!item)return null;
  const service=rel.type==='service-candidate';
  const options=rows.map(x=>({value:x.id,label:[x.callerRoute?.path,x.method,x.endpoint,'·',x.source.file.split('/').pop()+'#'+(x.source.line??'–')].filter(Boolean).join(' ')}));
  function location(ref:SourceRef){
    const url=link?.(ref.file,ref.line);
    const text=ref.file+(ref.line?'#L'+ref.line:'');
    return <div className="break-all font-mono text-[11px] leading-4">{url?<a className="text-[var(--at-link)] underline" href={url} target="_blank" rel="noopener noreferrer">{text} ↗</a>:text}</div>;
  }
  function stop(id:string,ref:SourceRef|undefined,data:ComponentView|undefined,first:boolean){
    const node=view.elements.find(n=>n.id===id);
    const group=ref && !(first&&ref.note==='shared code') ? data?.components.find(x=>x.members.some(m=>m.path===ref.file)):undefined;
    return <section className="relative space-y-1 border-l-2 border-[var(--at-line-strong)] pb-3 pl-4">
      <span aria-hidden className="absolute -left-[5px] top-1 h-2 w-2 rounded-full bg-[var(--at-link)]"/>
      <div className="text-[11px] text-[var(--at-muted)]">{first?(vi?'Nơi gọi / sử dụng':'Caller / consumer'):(vi?'Đích':'Destination')}</div>
      <strong className="block break-words text-sm">{node?.name??id}</strong>
      {group && <div>{group.name}</div>}
      {!first && item.target?.handler && <div className="break-all font-mono">{item.target.handler}</div>}
      {ref && location(ref)}
      {node?.drillable && <div className="flex flex-wrap gap-1 pt-1">
        {loading && !data ? <span role="status">{vi?'Đang tìm nhóm…':'Finding component…'}</span> :
        <Button size="small" onClick={()=>go({level:'components',container:id,component:group?.id,focus:group?.id})}>
          {group?(vi?'Xem nhóm':'Component'):(vi?'Mở ứng dụng':'Open app')}</Button>}
        {group && ref && <Button size="small" onClick={()=>go({level:'files',container:id,component:group.id,focus:ref.file})}>{vi?'Tệp và phụ thuộc':'File dependencies'}</Button>}
      </div>}
    </section>;
  }
  const target=item.target;
  const route=target?.route ?? (service && item.method && item.endpoint ? {method:item.method.toUpperCase(),path:item.endpoint}:undefined);
  return <div className="space-y-3 text-xs">
    <h3 className="font-semibold text-sm">{vi?'Từ tổng quan đến mã nguồn':'From overview to code'}</h3>
    {service && <p className="rounded-lg border border-amber-500/50 p-2">{vi?'Quan hệ dự kiến. Khớp tên trong mã, chưa xác minh địa chỉ hoặc broker.':'Candidate only. Static match, address or broker unverified.'}
      {item.method==='send' && (vi?' send() cần được subscribe để gửi.':' send() requires a subscription.')}
      {item.method==='emit' && (vi?' Sự kiện có thể có nhiều nơi nhận.':' An event can reach multiple subscribers.')}</p>}
    <Select className="w-full" aria-label={vi?'Chọn bằng chứng':'Select evidence'} showSearch={{optionFilterProp:'label'}} value={item.id} options={options} onChange={select} popupMatchSelectWidth={420}/>
    {rel.evidenceCount>items.length && <p>{vi?'Đang xem trang đầu. Mở chi tiết bên dưới để tìm toàn bộ.':'First page only. See details below for all evidence.'}</p>}
    <div className="ml-1">
      {stop(rel.source,item.source,from,true)}
      <div className="border-l-2 border-dotted border-[var(--at-line-strong)] pb-4 pl-4">
        <div className="break-all font-semibold text-[var(--at-link)]">↓ {rel.protocol} {item.method!==rel.protocol&&item.method} {item.endpoint??rel.label}</div>
        {item.contract && location(item.contract)}
      </div>
      {stop(rel.target,item.target,to,false)}
    </div>
    {item.callerRoute && flow && <Button block type="primary" onClick={()=>go({level:'flows',container:rel.source,entry:entryLocator(item.callerRoute!)})}>
      {vi?'Xem từ':'Trace from'} {item.callerRoute.method} {item.callerRoute.path} →
    </Button>}
    {target?.line && route && flow && <Button block type={item.callerRoute?'default':'primary'} onClick={()=>go({level:'flows',container:rel.target,entry:entryLocator({...route,file:target.file,line:target.line!})})}>
      {service?(vi?'Theo vào hàm xử lý bên nhận →':'Trace receiving handler →'):(vi?'Theo dõi xử lý ở máy chủ →':'Trace backend handler →')}</Button>}
    <p className="text-[var(--at-muted)]">{vi?'Các bước dựa trên mã nguồn, chưa quan sát khi chạy.':'Based on source, not runtime observations.'}</p>
  </div>;
}
