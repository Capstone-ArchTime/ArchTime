import { Link } from 'react-router-dom';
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
};

export function C4Health({data:h,view,vi,project,manage,source,active,node,choose}:Props) {
  const t = (a:string,b:string)=>vi?a:b;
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
    <p className="text-[var(--at-muted)]">{t('Số trên ô là số vi phạm mở. Đỏ có lỗi, vàng có cảnh báo hoặc vòng lặp.','Badges count open findings. Red means errors, amber warnings or cycles.')}
      {' ↻ '+t('vòng lặp','cycle')+' · HOT '+t('điểm nóng','hotspot')+' · ≋ '+t('phạm vi rộng (suy luận)','possible broad scope')}</p>
    <p>{sampled?days+' '+t('ngày','days')+' · '+sampled+' '+t('commit đã mine trên first-parent','mined first-parent commits')+(partial?t(' · một phần',' · partial'):''):t('Thiếu lịch sử first-parent','First-parent history unavailable')}</p>
    <details><summary className="cursor-pointer">{t('Cách đọc tín hiệu','How to read the signals')}</summary>
      <p>{t('HOT là nhóm 25% có nhiều commit nhất, gồm cả đồng hạng, tối thiểu 3 commit. Chỉ tính các tệp hiện thuộc thành phần.','HOT covers the top quarter by commits, including ties, with at least three commits. Only current members count.')}</p>
      <p>{t('≋ cần ít nhất 20 tệp và gấp đôi trung vị trên, ít nhất 3 nhóm đường dẫn API và 3 phụ thuộc đi. Đây là gợi ý để kiểm tra.','≋ requires at least 20 files and twice the upper median, three API path groups and three outgoing dependencies. Treat it as a review suggestion.')}</p>
    </details>
    {row && <div className="rounded border border-[var(--at-line)] p-2">
      <b>{names.get(row.id)}</b>
      <p>Fan-in {row.fanIn} · Fan-out {row.fanOut} · {t('import chạy mã nội bộ','internal runtime imports')}</p>
      {h.check==='current' && <p>{row.errors} {t('lỗi','errors')} · {row.warnings} {t('cảnh báo','warnings')}</p>}
      {row.change && <><p>{row.change.commits}/{sampled} commit · {row.change.level==='hot'?t('điểm nóng','hot'):row.change.level==='stable'?t('ổn định','stable'):t('hoạt động','active')}</p>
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
    <details><summary className="cursor-pointer">{t('Mọi thành phần · vào / ra · commit','All components · in / out · commits')}</summary>
      {h.components.slice().sort((a,b)=>(b.change?.commits??0)-(a.change?.commits??0)).map(c=>
        <button key={c.id} className={button} onClick={()=>choose('node:'+c.id)}>
          {names.get(c.id)} · {c.fanIn}/{c.fanOut} · {c.change?.commits??'—'} {c.change?.level==='hot'?'HOT':''} {c.broad?'≋':''}
        </button>)}
    </details>
    {manage && <Link className={link} to={'/project-maintainer/conformance?'+url}>{t('Mở kiểm tra tuân thủ','Open conformance')}</Link>}
    {!!h.tasks.length && <p>{t('Task của commit đang xem','Tasks on observed commit')} · {h.tasks.map(task=>
      <Link key={task} className={link+' mr-2'} to={'/tasks?'+new URLSearchParams({projectId:project,task})}>{task}</Link>)}</p>}
  </section>;
}
