import { lazy, Suspense } from 'react';
import { Button, Spin } from 'antd';
import { TriangleAlert } from 'lucide-react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './auth-context';
import { canAccess, roleHome } from './permissions';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({ checking: 'Verifying session', down: 'Session verification unavailable', retry: 'Retry', signIn: 'Back to sign in' },
  { checking: 'Đang kiểm tra phiên đăng nhập', down: 'Chưa kiểm tra được phiên đăng nhập', retry: 'Thử lại', signIn: 'Về trang đăng nhập' });

const AccessDenied = lazy(() => import('@/components/AccessDenied'));

export default function RouteGuard() {
  const { user, loading, error, retry, signOut } = useAuth();
  const location = useLocation(), m = useMessages(MSG);
  if (loading) return <div className="min-h-screen bg-[var(--at-page)] flex items-center justify-center" role="status" aria-label={m('checking')}><Spin size="large" /></div>;
  // Drawn from what is already loaded: when the server cannot be reached, another chunk could not be read either.
  if (error) return <div className="min-h-screen bg-[var(--at-page)] p-8"><div role="alert" className="flex flex-col items-center px-8 py-12 text-center">
    <TriangleAlert size={72} strokeWidth={1.5} aria-hidden="true" className="mb-6 text-[var(--at-warn)]" />
    <h1 className="text-2xl text-[var(--at-text)]">{m('down')}</h1>
    <p className="mt-2 text-sm text-[var(--at-muted)]">{error}</p>
    <div className="mt-6 flex flex-wrap justify-center gap-2"><Button type="primary" onClick={retry}>{m('retry')}</Button><Button onClick={signOut}>{m('signIn')}</Button></div>
  </div></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search + location.hash }} />;
  if (!canAccess(user.role, location.pathname)) return <div className="min-h-screen bg-[var(--at-page)] p-8"><Suspense fallback={null}><AccessDenied home={roleHome[user.role]} /></Suspense></div>;
  return <Outlet key={user.id} />;
}
