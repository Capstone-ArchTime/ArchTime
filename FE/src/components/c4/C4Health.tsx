import { Link } from 'react-router-dom';
import { projectHref } from '@/features/project-routes';
import { Flame } from 'lucide-react';
import { HEAT_COLOR } from '@/features/architecture/heat';
import Term from '@/components/Term';
import type { HealthView } from '@/features/c4/health';
import type { ComponentView } from '@/features/c4/types';
import type { SourceLink } from './C4Inspector';

type Props = {
  data: HealthView;
  view: ComponentView;
  vi: boolean;
  project: string;
  manage?: boolean;
  source?: SourceLink;
  active?: string;
  node?: string;
  choose: (key?:string)=>void;
  /** The drawing is light: the flames take its colours. */
  light?: boolean;
};

export function C4Health({data:h,view,vi,project,manage,source,active,node,choose,light=false}:Props) {
  const t = (a:string,b:string)=>vi?a:b;
  const flame = (level?:string)=> level==='hot'||level==='active'
    ? <Flame size={12} aria-label={level==='hot'?t('Hay thay đổi','Changes often'):t('Đang thay đổi','Changing')} className="inline align-[-2px]" style={{color:HEAT_COLOR[light?'light':'dark'][level],fill:HEAT_COLOR[light?'light':'dark'][level],fillOpacity:0.35}}/> : null;
  const names = new Map(view.components.map(c=>[c.id,c.name]));
  const row = h.components.find(c=>c.id===node);
  const link = 'text-[var(--at-link)] underline';
  const file = (path:string)=>{
    const url = source?.(path);
    return url?<a href={url} className={link} target="_blank" rel="noreferrer">{path}</a>:path;
  };
  const {days,sampled,partial}=h.history;
  const labels:Record<string,string>={
    'forbidden-dependency':t('Phụ thuộc bị cấm','Forbidden dependency'),
    'missing-required-dependency':t('Thiếu phụ thuộc bắt buộc','Missing required dependency'),
    'undeclared-dependency':t('Phụ thuộc chưa khai báo','Undeclared dependency'),
    convention:t('Quy ước','Convention')
  };
  const url = new URLSearchParams({projectId:project,snapshotId:h.snapshotId});
  const button = 'block w-full rounded p-1.5 text-left hover:bg-[var(--at-hover)] aria-pressed:bg-[var(--at-hover)]';
  return <section className="mb-4 space-y-2 border-b border-[var(--at-line)] pb-3 text-xs leading-5 [overflow-wrap:anywhere]">
    <div className="flex justify-between"><strong>{t('Tình trạng kiến trúc','Architecture health')}</strong>
      {active && <button className={link} onClick={()=>choose()}>{t('Bỏ tập trung','Clear focus')}</button>}</div>
    {view.mapping?.stale && <b className="text-[var(--at-warn)]">{t('Mapping đã cũ. Cần kiểm tra lại các nhóm tệp.','Stale mapping. Review file groups.')}</b>}
    <p>{h.check==='current'?t('Vi phạm chưa xử lý','Open findings')+' · '+h.findings.length:
      h.check==='stale'?t('Kết quả kiểm tra đã cũ','Outdated check'):t('Chưa kiểm tra tuân thủ','Conformance unchecked')}
      {!!h.skipped && ' · '+h.skipped+' '+t('ngoài phạm vi hoặc chưa gán được','outside scope or unassigned')}</p>
    <p className="text-[var(--at-muted)]">{t('Số = vi phạm mở','Number = open findings')} · ↻ <Term id="cycle">{t('vòng lặp','cycle')}</Term> · {flame('hot')} <Term id="hotspot">{t('hay thay đổi','changes often')}</Term> · ≋ <Term id="broad">{t('phạm vi rộng','broad scope')}</Term>
      {' · '}{sampled?days+' '+t('ngày','days')+', '+sampled+' commit'+(partial?t(' (một phần)',' (partial)'):''):t('thiếu lịch sử','no history')}</p>
    {row && <div className="rounded border border-[var(--at-line)] p-2">
      <b>{names.get(row.id)}</b>
      <p>Fan-in {row.fanIn} · Fan-out {row.fanOut} · {t('import chạy mã nội bộ','internal runtime imports')}</p>
      {h.check==='current' && <p>{row.errors} {t('lỗi','errors')} · {row.warnings} {t('cảnh báo','warnings')}</p>}
      {row.change && <><p>{row.change.commits}/{sampled} commit · {flame(row.change.level)} {row.change.level==='hot'?t('hay thay đổi','changes often'):row.change.level==='stable'?t('ổn định','stable'):t('đang thay đổi','changing')}</p>
        {row.change.topFiles.map(f=><div key={f.file}>{file(f.file)} × {f.commits}</div>)}</>}
      {row.broad && <p>≋ {t('Suy luận từ','Inferred from')} {row.files.length} {t('tệp','files')} (≥ {row.minimum}), fan-out ≥ 3, ≥ 3 {t('nhóm đường dẫn','route groups')} · {row.groups.join(', ')}</p>}
    </div>}
    <div className="max-h-72 overflow-auto">
      {h.findings.filter(f=>!row || f.nodes.includes(row.id)).map(f=><div key={f.id}>
        <button className={button} aria-pressed={active===f.id} onClick={()=>choose(f.id)}>
          <b>{f.severity==='error'?t('Lỗi','Error'):t('Cảnh báo','Warning')}</b> · {labels[f.type]??f.type}
          <br/>{f.source}{f.target && ' → '+f.target}
        </button>
        {active===f.id && <div className="pl-2">
          <p>{t('Quy tắc','Rule')} · {f.rule || labels[f.type]}</p>
          {f.type==='missing-required-dependency' && <p>{t('Không có import tương ứng trong lần kiểm tra.','No corresponding import in the check.')}</p>}
          {f.imports.map((p,i)=><div key={i}>{file(p.from)} → {file(p.to)}</div>)}
          {f.total>f.imports.length && <p>{f.imports.length}/{f.total} imports</p>}
          {!f.imports.length && f.files.map(p=><div key={p}>{file(p)}</div>)}
          <p>{t('Ghi nhận tại','Observed at')} {h.hash.slice(0,10)} · {t('chưa biết commit gây ra','introducing commit unknown')}</p>
        </div>}
      </div>)}
      {h.cycles.map((c,i)=><button key={i} className={button} aria-pressed={active==='cycle'+i} onClick={()=>choose('cycle'+i)}>↻ {c.nodes.map(id=>names.get(id)).join(' · ')}</button>)}
    </div>
    <details><summary className="cursor-pointer">{t('Mọi thành phần · ','All components · ')}<Term id="fanInOut">{t('vào / ra','in / out')}</Term>{' · commit'}</summary>
      {h.components.slice().sort((a,b)=>(b.change?.commits??0)-(a.change?.commits??0)).map(c=>
        <button key={c.id} className={button} onClick={()=>choose('node:'+c.id)}>
          {names.get(c.id)} · {c.fanIn}/{c.fanOut} · {c.change?.commits??'—'} {flame(c.change?.level)} {c.broad?'≋':''}
        </button>)}
    </details>
    {manage && <Link className={link} to={projectHref(project,'/project-maintainer/conformance',url)}>{t('Mở kiểm tra tuân thủ','Open conformance')}</Link>}
    {!!h.tasks.length && <p>{t('Task của commit đang xem','Tasks on observed commit')} · {h.tasks.map(task=>
      <Link key={task} className={link+' mr-2'} to={projectHref(project,'/tasks',{task})}>{task}</Link>)}</p>}
  </section>;
}
