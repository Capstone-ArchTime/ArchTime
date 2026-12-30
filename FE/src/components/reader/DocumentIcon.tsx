import { FileText, Presentation, ScrollText } from 'lucide-react';
import type { DocumentType } from '@/features/document-sources';

const ICON = { pdf: FileText, docx: ScrollText, pptx: Presentation } as const;
export default function DocumentIcon({ type, size = 14 }: { type: DocumentType; size?: number }) {
  const Icon = ICON[type];
  return <Icon size={size} aria-hidden="true" className="shrink-0 text-[var(--at-link)]" />;
}
