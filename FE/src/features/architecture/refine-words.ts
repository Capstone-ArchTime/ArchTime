import type { Outlook } from './refine-mode.ts';
import { defineMessages, message } from '../../i18n/define.ts';
import { formatNumber } from '../../i18n/format.ts';

// The words for what an AI refinement may do (refine-mode.ts), used under the button, in its tooltip and before sending.

export const OUTLOOK = defineMessages({
  refine: 'The AI may name the components and move some files between them. Every move is checked against the dependencies.',
  nameOnly: 'The AI only names the components. The files stay where their dependencies put them.',
  whyFiles: 'Reason: this snapshot has {files} files, more than the {max} that are regrouped.', whyLarge: 'Reason: this snapshot has too many files to regroup.',
  whyLimit: 'Reason: regrouping needs about {need} tokens and this model takes {limit} per request.', whyLimitShort: 'Reason: regrouping needs more than this model takes per request.',
  personal: 'Your AI credit is used up.', owner: 'The AI credit of this workspace’s owner is used up.', organization: 'This organization’s AI credit is used up.', resets: 'It starts again on {date}.',
  still: 'The map grouped by dependencies needs no AI and stays available.', plans: 'Plans & billing', low: '{n}% of the AI credit is left.',
}, {
  refine: 'AI được đặt tên thành phần và chuyển một số tệp giữa các thành phần. Mỗi lần chuyển đều được kiểm tra theo phụ thuộc.',
  nameOnly: 'AI chỉ đặt tên cho các thành phần. Tệp giữ nguyên chỗ mà phụ thuộc đã xếp.',
  whyFiles: 'Lý do: phiên bản này có {files} tệp, nhiều hơn mức {max} tệp được nhóm lại.', whyLarge: 'Lý do: phiên bản này có quá nhiều tệp để nhóm lại.',
  whyLimit: 'Lý do: nhóm lại cần khoảng {need} token, còn mô hình này nhận {limit} token mỗi yêu cầu.', whyLimitShort: 'Lý do: nhóm lại cần nhiều hơn mức mô hình này nhận trong một yêu cầu.',
  personal: 'Bạn đã dùng hết credit AI.', owner: 'Chủ của workspace này đã dùng hết credit AI.', organization: 'Tổ chức này đã dùng hết credit AI.', resets: 'Credit được tính lại từ {date}.',
  still: 'Bản đồ nhóm theo phụ thuộc không cần AI nên vẫn dùng được.', plans: 'Gói và thanh toán', low: 'Còn {n}% credit AI.',
});

/** The same sentences as plain text, for the dialog that asks before anything is sent. */
export function outlookText({ mode, reason }: Outlook): string {
  if (!mode) return '';
  const n = (v: number) => formatNumber(v);
  const why = !reason ? null
    : reason.kind === 'files' ? (reason.files !== undefined && reason.maxFiles !== undefined ? message(OUTLOOK, 'whyFiles', { files: n(reason.files), max: n(reason.maxFiles) }) : message(OUTLOOK, 'whyLarge'))
      : reason.need !== undefined && reason.limit !== undefined ? message(OUTLOOK, 'whyLimit', { need: n(reason.need), limit: n(reason.limit) }) : message(OUTLOOK, 'whyLimitShort');
  return [message(OUTLOOK, mode === 'refine' ? 'refine' : 'nameOnly'), why].filter(Boolean).join(' ');
}
