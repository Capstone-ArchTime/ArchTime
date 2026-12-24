// The pages that open without the shell of the app (components/AppShell): they use none of antd's messages or dialogs, so
// a first visit does not download them. A page that is not listed gets the shell, which is always safe; before listing one,
// tests/public-pages.test.mjs checks that nothing it imports calls App.useApp().
export const PUBLIC_PAGES: Readonly<Record<string, string>> = {
  '/': 'HomePage', '/auth/github/callback': 'GitHubCallback', '/forgot-password': 'ResetPassword', '/reset-password': 'ResetPassword',
  '/activate': 'ActivateAccount', '/invitations/accept': 'AcceptInvitation',
  '/terms': 'Terms', '/privacy': 'Privacy', '/faq': 'Faq', '/support': 'Support',
};
export const needsShell = (pathname: string) => !Object.hasOwn(PUBLIC_PAGES, pathname.replace(/(.)\/+$/, '$1'));
