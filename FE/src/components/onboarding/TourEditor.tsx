import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Select, Spin } from 'antd';
import { apiC4Source as api } from '@/features/c4/source';
import { bindTarget, catalog, matchesTarget, tourQuestion, type Catalog } from '@/features/c4/tour';
import type { TourTarget, WorkspaceRefs } from '@/features/onboarding-api';
import type { DraftStep } from '@/features/onboarding-view';

type Props = {project:string;step:DraftStep;vi:boolean;refs:WorkspaceRefs|null;change:(patch:Partial<DraftStep>)=>void;error?:string};
export default function TourEditor(props:Props){
  const [open,set]=useState(false);
  const {step,refs,change,vi}=props;
  return <div className="flex flex-wrap items-center gap-2 border border-[var(--at-line)] p-3">
    <Button onClick={()=>set(true)}>{vi?'Chọn góc nhìn C4':'Choose C4 view'}</Button>
    <span>{step.tour?.label}</span>
    <Select allowClear className="min-w-52" placeholder={vi?'ADR liên quan':'Related ADR'} value={step.adrId||undefined}
      onChange={v=>change({adrId:v??''})} options={refs?.decisions.map(d=>({value:d.id,label:'ADR-'+d.number+' · '+d.title}))}/>
    {props.error && <span role="alert">{props.error}</span>}
    {step.tour && <TargetCheck project={props.project} target={step.tour} vi={vi}/>}
    {open && <Picker {...props} close={()=>set(false)}/>}
  </div>;
}

/** Tells the path owner when the step's target no longer matches on the current snapshot, which learners would
 * otherwise be the first to find. Learners then see the target on the snapshot the step was written on. */
function TargetCheck({project,target,vi}:{project:string;target:TourTarget;vi:boolean}){
  const [result,set]=useState<{target:TourTarget;changed:boolean}>();
  useEffect(()=>{
    const a=new AbortController();
    catalog(api,project,target.level,target.container,a.signal)
      .then(c=>matchesTarget(c,target))
      .then(match=>{if(!a.signal.aborted)set({target,changed:!match})})
      .catch(()=>{});
    return ()=>a.abort();
  },[project,target]);
  if(result?.target!==target || !result.changed) return null;
  return <Alert className="basis-full" type="warning" showIcon title={vi
    ?'Đích này đã thay đổi trên snapshot hiện tại. Người học sẽ thấy nó ở snapshot lúc soạn bước. Chọn lại góc nhìn để cập nhật.'
    :'This target has changed on the current snapshot. Learners will see it on the snapshot the step was written on. Choose the view again to update it.'}/>;
}

function Picker({project,step,change,vi,close}:Props & {close:()=>void}){
  const t=(v:string,e:string)=>vi?v:e;
  const [level,setLevel]=useState<TourTarget['level']>('containers');
  const [container,setContainer]=useState<string>();
  const [root,setRoot]=useState<Catalog['root']>();
  const [data,setData]=useState<Catalog>();
  const [index,pick]=useState<number>();
  const [failed,fail]=useState(false);
  const [busy,wait]=useState(false);
  const [answer,suggest]=useState('');
  const [useAnswer,accept]=useState(false);
  useEffect(()=>{
    const a=new AbortController();
    if(!root || level==='containers' || container){
      catalog(api,project,level,container,a.signal,root).then(c=>{
        if(!a.signal.aborted){setRoot(c.root);setData(c)}
      }).catch(()=>{if(!a.signal.aborted)fail(true)});
    }
    return ()=>a.abort();
  },[project,root,level,container]);
  function reset(){setData(undefined);pick(undefined);suggest('');accept(false);fail(false)}
  const item=index===undefined?undefined:data?.options[index];
  const blocked=!item||!!data?.components?.mapping?.stale;
  async function apply(ai:boolean){
    if(!data||!item||blocked)return;
    wait(true);fail(false);
    try{
      const tour=await bindTarget(data,item);
      if(ai){
        const r=await api.askDiagram!(project,tourQuestion(tour,vi));
        if(!('data' in r)||r.data.snapshotId!==tour.snapshotId)throw Error();
        suggest(r.data.answer.slice(0,4000));accept(false);
      }else{
        change({tour,...(!step.title.trim()?{title:tour.label.slice(0,120)}:{}),...(useAnswer?{body:answer}:{})});
        close();
      }
    }catch{fail(true)}finally{wait(false)}
  }
  return <Modal open title={t('Soạn bước C4','Author C4 step')} onCancel={close} onOk={()=>void apply(false)}
    okButtonProps={{disabled:blocked||busy}} okText={t('Áp dụng vào bản nháp','Apply to draft')} cancelText={t('Hủy','Cancel')}>
    <div className="space-y-3">
      <Select disabled={!root||busy} className="w-full" value={level} onChange={v=>{reset();setLevel(v);setContainer(undefined)}}
        options={[{value:'containers',label:'C2'},{value:'components',label:'C3'},{value:'flows',label:'Feature Flow'}]}/>
      {level!=='containers' && <Select className="w-full" disabled={busy} placeholder="Container" value={container}
        onChange={v=>{reset();setContainer(v)}} options={root?.elements.filter(n=>n.drillable).map(n=>({value:n.id,label:n.name}))}/>}
      {data?<Select showSearch={{optionFilterProp:'label'}} className="w-full" disabled={busy}
        placeholder={t('Chọn tổng quan, nút, quan hệ hoặc endpoint','Choose overview, node, edge or endpoint')} value={index}
        options={data.options.map((o,i)=>({value:i,label:(o.type==='overview'?t('Tổng quan · ','Overview · '):'')+o.label}))}
        onChange={v=>{pick(v);suggest('');accept(false)}}/>:!failed&&(container||level==='containers')?<Spin/>:null}
      {data?.components?.mapping?.stale && <Alert type="warning" title={t('Mapping đã cũ','Stale mapping')}/>}
      {failed && <Alert type="warning" title={t('Không thể tải hoặc tạo gợi ý. Kiểm tra dữ liệu và quyền truy cập.','Unable to load data or generate a suggestion. Check permissions.')}/>}
      <p className="text-xs">{t('AI xếp hạng bằng chứng để Mentor tạo gợi ý. Câu hỏi và mô tả sơ đồ có thể được gửi đến nhà cung cấp bên ngoài.','AI ranks evidence for the suggestion. The question and diagram descriptions may be sent to an external provider.')}</p>
      <Button disabled={blocked} loading={busy} onClick={()=>void apply(true)}>{t('Nhờ AI Mentor giải thích (có thể tính phí)','Ask AI Mentor to explain (may use credits)')}</Button>
      {answer && <><p className="max-h-52 overflow-auto whitespace-pre-wrap">{answer}</p><label><input type="checkbox" checked={useAnswer} onChange={e=>accept(e.target.checked)}/> {t('Thay lời giải thích bằng gợi ý trên','Replace explanation with this suggestion')}</label></>}
    </div>
  </Modal>;
}
