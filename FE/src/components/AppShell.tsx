import type { ReactNode } from 'react';
import { App as AntApp } from 'antd';

// What the pages of the app need and the public pages do not: antd's messages, notifications and dialogs
// (App.useApp()), and the guard of the signed-in pages with its buttons. App.tsx loads it in one piece, beside the page.
export { default as RouteGuard } from '@/auth/RouteGuard';
export function Messages({ children }: { children: ReactNode }) { return <AntApp>{children}</AntApp>; }
