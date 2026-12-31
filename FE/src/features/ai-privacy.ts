import { defineMessages, message } from '../i18n/define.ts';
import type { ChatModelNote } from './chat-history.ts';

export const AI_PRIVACY = defineMessages({
  before: 'Your question and data of this workspace go to the AI model set up for it, which may be an outside service.',
  outside: 'Model: {name}. Your question and data of this workspace are sent to {host}, an outside service.',
  inside: 'Model: {name}, on {host}, inside the network of this server.',
}, {
  before: 'Câu hỏi và dữ liệu của không gian làm việc này được gửi tới mô hình AI đã cấu hình, có thể là dịch vụ bên ngoài.',
  outside: 'Mô hình: {name}. Câu hỏi và dữ liệu của không gian làm việc này được gửi tới {host}, một dịch vụ bên ngoài.',
  inside: 'Mô hình: {name}, tại {host}, trong mạng của máy chủ này.',
});

/** Where the question goes. Known only once a model has answered; before that, nothing is promised. */
export function aiPrivacyText(model: ChatModelNote | null | undefined): string {
  if (!model?.name || !model.host) return message(AI_PRIVACY, 'before');
  return message(AI_PRIVACY, model.external ? 'outside' : 'inside', { name: model.name, host: model.host });
}
