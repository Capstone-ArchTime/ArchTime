import { Tooltip } from 'antd';
import type { ReactNode } from 'react';
import { term } from '@/features/glossary';
import type { TermId } from '@/features/glossary';
import { useLanguage } from '@/i18n';

/** A word of the glossary (features/glossary.ts): dotted underline, its one-sentence definition on hover or focus. */
export default function Term({ id, children }: { id: TermId; children?: ReactNode }) {
  const language = useLanguage() === 'vi' ? 'vi' : 'en';
  const { word, definition } = term(id, language);
  return <Tooltip title={definition}>
    <span tabIndex={0} className="cursor-help underline decoration-dotted decoration-from-font underline-offset-2">{children ?? word}</span>
  </Tooltip>;
}
