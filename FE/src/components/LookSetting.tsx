import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Segmented } from 'antd';
import { onStartLook, saveStartLook, type StartLook } from '@/features/start-look';
import { loadSkin } from '@/hybrid/load';
import { lookNow } from '@/hybrid/look';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({ label: 'Look of the pages', help: 'The new look is being tried out: Start here, Feature Journey, the architecture map and Compare are drawn anew. Kept in this browser.', now: 'New', old: 'Usual' },
  { label: 'Giao diện', help: 'Giao diện mới đang được dùng thử: Bắt đầu, Hành trình tính năng, bản đồ kiến trúc và So sánh được vẽ lại. Lựa chọn lưu trong trình duyệt này.', now: 'Mới', old: 'Thường dùng' });

/** Which look this person has, where every other display choice is. Nothing in a build without the new one. */
export default function LookSetting({ row }: { row: (label: string, help: string, control: ReactNode) => ReactNode }) {
  const m = useMessages(MSG), look = useSyncExternalStore(onStartLook, lookNow);
  if (!loadSkin) return null;
  return row(m('label'), m('help'), <Segmented<StartLook> value={look} aria-label={m('label')} onChange={saveStartLook} options={[{ value: 'new', label: m('now') }, { value: 'old', label: m('old') }]} />);
}
