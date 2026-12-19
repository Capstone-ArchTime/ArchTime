import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, Button, Modal, Spin } from 'antd';
import C4Explorer, { type C4Place } from '../c4/C4Explorer';
import { apiC4Source } from '@/features/c4/source';
import { resolveTour, verifiedSource, type Catalog } from '@/features/c4/tour';
import type { LearnerPath, LearnerStep, TourTarget } from '@/features/onboarding-api';

interface Props {
  path:LearnerPath; vi:boolean; start:number; close:()=>void;
  details:(step:LearnerStep)=>ReactNode;
  action:(step:LearnerStep)=>ReactNode;
}
export default function GuidedTour({path,vi,start,close,details,action}:Props){
  const [index,move]=useState(start);
  const [show,present]=useState(false);
  const step=path.steps[index];
  const t=(a:string,b:string)=>vi?a:b;
  if(!step)return null;
  return <Modal open width="98vw" footer={null} closable={false} onCancel={close} keyboard={!show}
    style={{top:8,paddingBottom:0}} styles={{body:{height:'calc(100dvh - 68px)',display:'flex',flexDirection:'column'}}}>
    <div className="flex flex-wrap items-center gap-2 pb-2">
      <strong className="mr-auto">{index+1} / {path.steps.length} · {step.title} {step.progress.completed?'✓':''}</strong>
      <Button disabled={!index} onClick={()=>move(index-1)}>← {t('Trước','Previous')}</Button>
      <Button disabled={index===path.steps.length-1} onClick={()=>move(index+1)}>{t('Tiếp','Next')} →</Button>
      <Button onClick={()=>present(!show)}>{show?t('Hiện chi tiết','Show details'):t('Trình chiếu','Present')}</Button>
      <Button onClick={close}>{t('Đóng','Close')}</Button>
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-2 lg:flex-row">
      {step.tour && <div className="min-h-0 min-w-0 flex-1 border border-[var(--at-line)]">
        <Stop key={step.id} target={step.tour} project={path.projectId} vi={vi} show={show} present={present}/>
      </div>}
      {(!show||!step.tour) && <div className={'space-y-3 overflow-auto p-3 '+(step.tour?'max-h-[32vh] lg:max-h-full lg:w-72':'flex-1')}>
        {step.assessment && step.assessment.status!=='current' && <Alert type="warning" title={t('Bước cần xem lại','Step needs review')}/>}
        <p className="whitespace-pre-wrap">{step.body}</p>
        {details(step)}
        {action(step)}
      </div>}
    </div>
    {show && step.tour && <p className="max-h-24 overflow-auto pt-2 text-center">{step.body}</p>}
  </Modal>;
}

function Stop({project,target,vi,show,present}:{project:string;target:TourTarget;vi:boolean;show:boolean;present:(v:boolean)=>void}){
  const [data,set]=useState<Catalog>();
  const [changed,mark]=useState(false);
  const [problem,report]=useState<'stale'|'unavailable'>();
  const [retry,again]=useState(0);
  const [reset,resetView]=useState(0);
  const [place,go]=useState<C4Place>();
  const t=(a:string,b:string)=>vi?a:b;
  useEffect(()=>{
    const abort=new AbortController();
    resolveTour(apiC4Source,project,target,abort.signal).then(r=>{
      if(abort.signal.aborted)return;
      if(r.status==='stale'){report('stale');return}
      mark(r.status==='changed');set(r.catalog);
    }).catch(()=>{if(!abort.signal.aborted)report('unavailable')});
    return ()=>abort.abort();
  },[project,target,retry]);
  const source=useMemo(()=>data?verifiedSource(apiC4Source,project,data):null,[data,project]);
  const focus=useMemo(()=>target.id && (target.type==='node'||target.type==='edge')?{type:target.type,id:target.id}:null,[target]);
  if(problem)return <Alert type="warning" title={problem==='stale'?t('Bước đã cũ hoặc không còn khớp','Outdated or unmatched target'):t('Chưa xác minh được bước','Cannot verify this step')}
    description={target.label+' · '+t('Không tự chuyển sang đích khác.','No substitute was selected.')}
    action={<Button onClick={()=>{report(undefined);again(n=>n+1)}}>{t('Thử lại','Retry')}</Button>}/>;
  if(!source||!data)return <Spin/>;
  const initial:C4Place={level:target.level,container:target.container,focus:'',entry:target.type==='entry'?target.id:undefined};
  return <div className="flex h-full flex-col">
    <div className="flex items-center gap-2 px-2 text-xs">
      <span className="truncate">{target.label} · {data.root.provenance.snapshot.hash.slice(0,10)}</span>
      {!changed && target.snapshotId!==data.root.analysis?.snapshotId && <span>{t('Đã đối chiếu ở snapshot hiện tại','Verified on the current snapshot')}</span>}
      <Button size="small" type="link" onClick={()=>{go(undefined);present(false);resetView(n=>n+1)}}>{t('Về đích và xem bằng chứng','Return to target and inspect')}</Button>
    </div>
    {changed && <Alert type="info" showIcon className="!mx-2 !mb-1" title={t(
      'Đích này đã thay đổi từ khi bước được soạn (thêm hoặc bớt tệp, đổi tên hoặc đổi nhóm). Bạn đang xem kiến trúc ở snapshot lúc soạn bước; người phụ trách lộ trình cần chọn lại đích.',
      'This target has changed since the step was written (files added or removed, a rename or a regrouping). You are seeing the architecture at the snapshot the step was written on; the path owner needs to choose the target again.')}/>}
    <div className="min-h-0 flex-1">
      <C4Explorer key={reset} source={source} projectId={project} projectName={data.root.system.name}
        snapshotId={data.root.analysis!.snapshotId} place={place??initial} onPlace={go}
        tourFocus={place?undefined:focus} exportBase="c4-tour" presenting={show} onPresent={present}/>
    </div>
  </div>;
}
