import { Segmented, Tooltip } from 'antd';
import { Glasses, Microscope } from 'lucide-react';
import type { ViewMode } from '@/features/view-mode';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  label: 'How much to show', simple: 'Simple', expert: 'Expert',
  simpleTip: 'The drawing, its names and Ask AI: the analysis detail stays out of sight.',
  expertTip: 'Everything: evidence labels, tiers, loop groups, coverage, issues and the analysis switches.',
}, {
  label: 'Mức chi tiết', simple: 'Đơn giản', expert: 'Chuyên gia',
  simpleTip: 'Sơ đồ, tên các phần và Hỏi AI; chi tiết phân tích được ẩn đi.',
  expertTip: 'Hiện đủ: nhãn bằng chứng, tier, nhóm vòng lặp, độ phủ, vấn đề và các công tắc phân tích.',
});

/** Simple or expert pages, beside the workspace's other header controls. The choice is the account's. */
export default function ViewModeSwitch({ value, onChange }: { value: ViewMode; onChange: (mode: ViewMode) => void }) {
  const m = useMessages(MSG);
  const option = (mode: ViewMode, Icon: typeof Glasses) => ({
    value: mode,
    label: <Tooltip title={m(mode === 'simple' ? 'simpleTip' : 'expertTip')}>
      <span className="flex items-center gap-1 text-xs"><Icon size={12} aria-hidden="true" /><span className="hidden md:inline">{m(mode)}</span></span>
    </Tooltip>,
  });
  return <Segmented size="small" aria-label={m('label')} value={value} onChange={v => onChange(v as ViewMode)}
    options={[option('simple', Glasses), option('expert', Microscope)]} />;
}
