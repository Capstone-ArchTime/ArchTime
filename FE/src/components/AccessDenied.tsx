import { Button, Result } from 'antd';
import { Link } from 'react-router-dom';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({ title: 'Access denied', body: 'Your role cannot open this page. Nothing was changed.', back: 'Return to my workspace',
  wsTitle: 'You cannot open this workspace', wsBody: 'It no longer exists, or your account has not been added to it. Ask its project manager to invite you.', wsBack: 'See my workspaces' },
  { title: 'Bạn không có quyền mở trang này', body: 'Vai trò của bạn không mở được trang này. Không có gì bị thay đổi.', back: 'Về trang của tôi',
    wsTitle: 'Bạn không mở được không gian làm việc này', wsBody: 'Không gian này không còn, hoặc tài khoản của bạn chưa được thêm vào. Hãy nhờ quản lý dự án mời bạn.', wsBack: 'Xem các không gian của tôi' });

/** A page the account's role may not open, or (`workspace`) a workspace the server does not show this account. A chunk of its own: antd's Result carries three illustrations (30 kB) that the first load of every page does not need. */
export default function AccessDenied({ home, workspace }: { home: string; workspace?: boolean }) {
  const m = useMessages(MSG);
  return <Result status="403" title={<h1 className="text-2xl text-[var(--at-text)]">{m(workspace ? 'wsTitle' : 'title')}</h1>} subTitle={m(workspace ? 'wsBody' : 'body')} extra={<Link to={home}><Button type="primary">{m(workspace ? 'wsBack' : 'back')}</Button></Link>} />;
}
