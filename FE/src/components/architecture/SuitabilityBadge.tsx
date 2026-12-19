import { Popover, Tag } from 'antd';
import type { Suitability, SuitabilityLevel } from '@/features/architecture/overview';
import { useMessages } from '@/i18n/define';
import { ARCH_MSG } from './architecture-messages';

type M = ReturnType<typeof useMessages<typeof ARCH_MSG['en']>>;
const COLOR: Record<SuitabilityLevel, string> = { supported: 'green', partial: 'blue', limited: 'gold', unsupported: 'red' };

/** The reasons, in the page language when known, else the server's sentence. */
function reasonText(m: M, s: Suitability, r: { code: string; text: string }): string {
  try { return m(`r_${r.code}` as Parameters<M>[0], { language: s.primaryLanguage ?? '' }); } catch { return r.text; }
}

/** The details of a repository's suitability: language, frameworks, tags and the reasons for its level (design 06 §6.2). */
export function SuitabilityDetails({ suitability: s }: { suitability: Suitability }) {
  const m = useMessages(ARCH_MSG);
  return <div className="max-w-sm space-y-1.5 text-xs">
    {s.primaryLanguage && <p>{m('suitLanguage', { language: s.primaryLanguage, share: Math.round(s.tsJsShare * 100), files: s.sourceFiles })}</p>}
    {s.frameworks.length > 0 && <p>{m('suitFrameworks', { list: s.frameworks.join(', ') })}</p>}
    <p>{m('suitTags', { count: s.tags })}{s.monorepo ? ` · ${m('suitMonorepo')}` : ''}</p>
    <ul className="list-disc space-y-0.5 pl-4">{s.reasons.map(r => <li key={r.code}>{reasonText(m, s, r)}</li>)}</ul>
    {s.level !== s.scanLevel && <p className="text-[var(--at-warn)]">{m('suitLowered', { scan: m(`suit_${s.scanLevel}` as Parameters<M>[0]) })}</p>}
  </div>;
}

/** CF-04: one tag saying how well ArchTime can read the repository, with its reasons on hover or focus. */
export default function SuitabilityBadge({ suitability }: { suitability: Suitability }) {
  const m = useMessages(ARCH_MSG);
  return <Popover title={m('suitTitle')} content={<SuitabilityDetails suitability={suitability} />} trigger={['hover', 'focus', 'click']}>
    <Tag tabIndex={0} color={COLOR[suitability.level]} className="m-0 cursor-help">{m(`suit_${suitability.level}` as Parameters<M>[0])}</Tag>
  </Popover>;
}
