import { useMemo, useState, type ReactNode } from 'react';
import { Button, Checkbox, Modal, Radio } from 'antd';
import { downloadBlob } from '@/components/architecture/export';
import { capture, packageData, standalone, type Capture } from '@/features/c4/offline';
import template from '@/features/c4/viewer.html?raw';

import { OfflineContext as Open } from './offlineContext';

// The parent keys this provider by project, source, snapshot and analysis revision.
// Pins live only in memory and must be explicitly selected before sharing.
export function OfflineExport({children,vi}:{children:ReactNode;vi:boolean}){
  const [pins,pin] = useState<Capture[]>([]);
  const [current,open] = useState<Capture>();
  return <Open.Provider value={open}>
    {children}
    {current && <Preview current={current} pins={pins} vi={vi} close={()=>open(undefined)}
      remove={item=>pin(pins.filter(p=>p!==item))}
      save={()=>{pin([...pins,current]);open(undefined)}}/>}
  </Open.Provider>;
}

function Preview({current,pins,vi,close,save,remove}:{
  current:Capture;pins:Capture[];vi:boolean;close:()=>void;save:()=>void;remove:(item:Capture)=>void;
}){
  const [technical,mode]=useState(false);
  const [paths,include]=useState(false);
  const [anonymous,mask]=useState(false);
  const [selected,select]=useState<Capture[]>([]);
  const t=(a:string,b:string)=>vi?a:b;
  const {html,json,sheets}=useMemo(()=>{
    const opts={technical,paths:technical && paths && !anonymous,anonymous};
    const sheets=[current,...pins.filter(p=>selected.includes(p))].map(p=>capture(p,opts));
    const json=packageData(sheets,opts,vi);
    return {html:standalone(template,json),json,sheets};
  },[current,pins,selected,technical,paths,anonymous,vi]);
  const blob=new Blob([html],{type:'text/html;charset=utf-8'});
  const same=pins.filter(p=>p.meta.demo===current.meta.demo && p.meta.hash===current.meta.hash);
  const refs=sheets.reduce((n,s)=>n+[...s.boxes,...s.links].reduce((m,item)=>m+item.refs.length,0),0);
  return <Modal open width={1100} onCancel={close} title={t('Xuất HTML tương tác · ngoại tuyến','Interactive HTML · offline')}
    footer={<div className="flex flex-wrap items-center justify-end gap-2">
      <small className="mr-auto">{sheets.length} {t('góc nhìn','views')} · {refs} {t('tham chiếu tệp','file references')} · {Math.ceil(blob.size/1024)} KB</small>
      <Button onClick={close}>{t('Đóng','Close')}</Button>
      <Button onClick={save}>{t('Ghim để xuất cùng góc nhìn khác','Pin for another export')}</Button>
      <Button type="primary" onClick={()=>downloadBlob('archtime-'+sheets[0].hash.slice(0,10)+'.html',blob)}>{t('Tải HTML','Download HTML')}</Button>
    </div>}>
    <div className="flex flex-wrap items-center gap-4">
      <Radio.Group value={technical} onChange={e=>{mode(e.target.value);include(false)}}>
        <Radio.Button value={false}>{t('Trình chiếu','Presentation')}</Radio.Button>
        <Radio.Button value={true}>{t('Bàn giao kỹ thuật','Technical handover')}</Radio.Button>
      </Radio.Group>
      <Checkbox checked={anonymous} onChange={e=>{mask(e.target.checked);include(false)}}>{t('Ẩn tên','Hide names')}</Checkbox>
      {technical && <Checkbox checked={paths} disabled={anonymous} onChange={e=>include(e.target.checked)}>{t('Kèm đường dẫn và vị trí bằng chứng','Include paths and evidence locations')}</Checkbox>}
    </div>
    <p className="my-2 text-xs">{t('Chỉ xuất phần đang vẽ. Ghim thêm C2, C3, tệp hoặc luồng trong cùng snapshot rồi chọn bên dưới. Không kèm mã nguồn. Kiểm tra tên trước khi chia sẻ.','Only drawn elements are included. Pin C2, C3, files or flows on this snapshot, then select them below. No source code. Check names before sharing.')}</p>
    {technical && <p className="mb-2 text-xs">{t('Chỉ dùng vị trí đã tải. Chọn cạnh và mở bằng chứng trước khi ghim để kèm tham chiếu của cạnh đó.','Only loaded locations are available. Inspect an edge before pinning to include its loaded references.')}</p>}
    <div className="mb-2 max-h-28 overflow-auto">{same.map((p,i)=><div key={i}>
      <Checkbox checked={selected.includes(p)} onChange={e=>select(e.target.checked?[...selected,p]:selected.filter(x=>x!==p))}>
        {p.level} · {p.meta.title} · {p.layout.nodes.length} / {p.layout.edges.length}
      </Checkbox><Button size="small" type="link" onClick={()=>remove(p)}>{t('Bỏ ghim','Unpin')}</Button>
    </div>)}</div>
    <iframe sandbox="allow-scripts" title="Offline HTML" className="w-full rounded border" style={{height:'49vh'}} srcDoc={html}/>
    <details><summary className="cursor-pointer">{t('Kiểm tra toàn bộ dữ liệu nhúng','Review all embedded data')}</summary>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(JSON.parse(json),null,2)}</pre>
    </details>
  </Modal>;
}
