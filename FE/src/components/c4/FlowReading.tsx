import {useState} from 'react';
import {Button, Select} from 'antd';
import type {FeatureFlow,FlowNode} from '@/features/c4/flow';
import {readingPaths} from '@/features/c4/journey';
import type {SourceLink} from './C4Inspector';

export function FlowReading({flow,vi,nameOf,select,component,link,diagram}:{
  flow:FeatureFlow;vi:boolean;nameOf:(id:string)=>string;select:(n:FlowNode)=>void;
  component:(n:FlowNode)=>void;link?:SourceLink;diagram:()=>void;
}){
  const paths=readingPaths(flow);
  const [index,setIndex]=useState(0);
  const path=paths[index]??paths[0]??[];
  const [current,setCurrent]=useState<string>();
  const rpc=path.some(x=>x.node.id.startsWith('rpc:'));
  return <section className="h-full overflow-y-auto px-5 py-4 text-sm">
    <div className="mx-auto max-w-4xl">
      <div className="flex items-center justify-between gap-3">
        <h2 className="break-all font-mono text-base font-semibold">{flow.entry.method} {flow.entry.path}</h2>
        <Button onClick={diagram}>{vi?'Sơ đồ đầy đủ':'Full diagram'} · {flow.nodes.length}</Button>
      </div>
      <p className="my-2 text-xs text-[var(--at-muted)]">{vi?'Một đường gọi trong mã. Các nhánh khác có thể chạy theo điều kiện riêng.':'One static call path. Other branches can have different conditions.'}</p>
      {paths.length>1 && <Select className="mb-3 w-full" value={index} onChange={i=>{setIndex(i);setCurrent(undefined)}}
        aria-label={vi?'Nhánh xử lý':'Processing branch'} options={paths.map((p,i)=>({value:i,label:(i+1)+' / '+paths.length+'   ·   '+p.slice(-3).map(x=>x.node.name).join(' → ')}))}/>}
      {rpc&&<p className="mb-2 rounded border border-amber-500/50 px-3 py-2 text-xs">{vi?'Đích dịch vụ được suy luận từ mã. Chưa xác minh kết nối khi chạy.':'Service target inferred from code. Runtime destination unverified.'}</p>}
      {!flow.coverage.complete&&<p className="mb-2 text-xs">{vi?'Luồng còn bước chưa xác định hoặc đã chạm giới hạn.':'Some steps are unresolved or truncated.'}</p>}
      <ol>{path.map(({node:n,edge},j)=>{
        const location=n.file && link?.(n.file,n.startLine);
        const side=n.containerId??flow.entry.containerId;
        const boundary=n.id.startsWith('rpc:') && n.kind==='boundary';
        const label=edge?.kind==='DATABASE_READ'?(vi?'Đọc':'Read'):edge?.kind==='DATABASE_WRITE'?(vi?'Ghi':'Write'):
          boundary?(vi?'Gọi dịch vụ':'Service call'):n.kind==='handler'?(vi?'Hàm xử lý':'Handler'):n.kind==='datastore'?(vi?'Kho dữ liệu':'Data store'):edge?.timing==='deferred'?(vi?'Xử lý sau':'Deferred'):'';
        return <li className="relative flex items-center gap-3 border-b border-[var(--at-line)] py-2" key={n.id}>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--at-fill)] font-mono text-xs">{j+1}</span>
          <button className="min-w-0 flex-1 text-left hover:underline" aria-pressed={current===n.id} onClick={()=>{setCurrent(n.id);select(n)}}>
            <span className="block break-all font-semibold" style={{color:boundary||current===n.id?'var(--at-link)':undefined}}>{n.name}</span>
            <span className="block break-all text-xs text-[var(--at-muted)]">{[nameOf(side),label,n.file&&n.file.split('/').at(-1)+'#'+n.startLine, n.basis==='UNKNOWN'||n.basis==='AMBIGUOUS'?n.basis:undefined].filter(Boolean).join(' · ')}</span>
          </button>
          {location&&<a className="text-xs text-[var(--at-link)]" href={location} target="_blank" rel="noreferrer">{vi?'Mã nguồn':'Source'} ↗</a>}
          {n.componentId&&<Button size="small" onClick={()=>component(n)}>C3</Button>}
        </li>;
      })}</ol>
    </div>
  </section>;
}
