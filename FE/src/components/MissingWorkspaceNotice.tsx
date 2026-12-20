import { Alert } from 'antd';
import { defineMessages, useMessages } from '@/i18n/define';
import { useMissingWorkspace } from '@/features/useProjectParam';

const MSG = defineMessages({
  missing: 'The workspace in that link has nothing to show here, or is not open to you, so this one is shown instead.',
}, {
  missing: 'Không gian làm việc trong liên kết đó không có gì để xem ở trang này, hoặc bạn chưa được mở, nên đang hiển thị không gian này.',
});

/** N10: says why the page shows another workspace than the link named (useSettledProject moved the URL to it). */
export default function MissingWorkspaceNotice() {
  const m = useMessages(MSG);
  return useMissingWorkspace() ? <Alert type="info" showIcon closable title={m('missing')} className="mb-4" /> : null;
}
