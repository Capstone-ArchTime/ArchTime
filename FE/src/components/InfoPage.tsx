import { useEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/auth-context';
import { roleHome } from '@/auth/permissions';
import { Logo } from '@/components/Logo';
import LanguageSwitch from '@/components/LanguageSwitch';
import ThemeSwitch from '@/components/ThemeSwitch';
import { INFO_PAGES } from '@/features/info-pages';
import { useT } from '@/i18n';
import { fontFamily } from '@/theme/fonts';

/** A block of text in an information page: a paragraph, or a list of short points. */
export type InfoBlock = string | { list: readonly string[] };
export type InfoSection = { id: string; title: string; body: readonly InfoBlock[] };

/**
 * The frame of the public information pages (Terms, Privacy, FAQ, Support): the logo, the four pages, the look and the
 * language, a title with the date the text last changed, and a footer that links the four again. They open signed in or
 * not and without the shell of the app (features/public-pages.ts), so nothing here may ask for antd’s App context (tests/public-pages.test.mjs).
 */
export default function InfoPage({ title, intro, updated, toc, children }: {
  title: string; intro?: ReactNode; updated?: string; toc?: readonly { id: string; title: string }[]; children: ReactNode;
}) {
  const t = useT();
  const { user, loading } = useAuth();
  useEffect(() => { document.title = `${title} · ArchTime`; }, [title]);
  // On a phone the four names do not fit: the open one is scrolled into the strip, not left past its edge.
  const nav = useRef<HTMLElement>(null), { pathname } = useLocation();
  useEffect(() => {
    const strip = nav.current, open = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (strip && open) strip.scrollLeft = Math.max(0, open.offsetLeft - strip.offsetLeft - 16);
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--at-page)] text-[var(--at-text)] antialiased" style={{ fontFamily: fontFamily.sans }}>
      <header className="sticky top-0 z-40 border-b border-[var(--at-line)] bg-[var(--at-chrome)] backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <Logo />
          <div className="flex items-center gap-3">
            <ThemeSwitch />
            <LanguageSwitch />
            {!loading && (user
              ? <Link to={roleHome[user.role]} className="hidden text-xs uppercase tracking-widest text-[var(--at-muted)] transition-colors hover:text-[var(--at-text-strong)] sm:inline-block" style={{ fontFamily: fontFamily.mono }}>{t('nav:/dashboard')}</Link>
              : <Link to="/login" className="hidden text-xs uppercase tracking-widest text-[var(--at-muted)] transition-colors hover:text-[var(--at-text-strong)] sm:inline-block" style={{ fontFamily: fontFamily.mono }}>{t('common.signIn')}</Link>)}
          </div>
        </div>
        <nav ref={nav} aria-label={t('info.nav')} className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {INFO_PAGES.map(p => (
            <NavLink key={p.path} to={p.path} end
              className={({ isActive }) => `whitespace-nowrap rounded px-3 py-1.5 text-sm transition-colors ${isActive ? 'bg-[var(--at-panel-2)] font-semibold text-[var(--at-text-strong)]' : 'text-[var(--at-muted)] hover:text-[var(--at-text-strong)]'}`}>
              {t(p.label)}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 content-start gap-10 px-6 py-12 lg:grid-cols-[minmax(0,1fr)_220px]">
        <article className="min-w-0 max-w-3xl">
          <h1 className="text-3xl font-bold tracking-tight text-[var(--at-text-strong)] sm:text-4xl">{title}</h1>
          {updated && <p className="mt-3 text-sm text-[var(--at-muted)]">{t('info.updated', { date: updated })}</p>}
          {intro && <div className="mt-6 text-base leading-relaxed text-[var(--at-text)]">{intro}</div>}
          <div className="mt-10 space-y-10">{children}</div>
        </article>
        {toc && toc.length > 0 && (
          <aside className="hidden lg:block">
            <nav aria-label={t('info.onThisPage')} className="sticky top-32">
              <p className="at-label mb-3 text-[var(--at-muted)]">{t('info.onThisPage')}</p>
              <ul className="space-y-2 border-l border-[var(--at-line)] text-sm">
                {toc.map(s => <li key={s.id}><a href={`#${s.id}`} className="-ml-px block border-l border-transparent pl-3 text-[var(--at-muted)] transition-colors hover:border-[var(--at-link)] hover:text-[var(--at-text-strong)]">{s.title}</a></li>)}
              </ul>
            </nav>
          </aside>
        )}
      </main>

      <footer className="border-t border-[var(--at-line)] bg-[var(--at-panel)]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-8 text-sm text-[var(--at-muted)] sm:flex-row">
          <p>{t('home.footer.copyright')}</p>
          <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            {INFO_PAGES.map(p => <li key={p.path}><Link to={p.path} className="transition-colors hover:text-[var(--at-text-strong)]">{t(p.label)}</Link></li>)}
          </ul>
        </div>
      </footer>
    </div>
  );
}

/** The sections of a page, each with its heading as an anchor that the table of contents points to. */
export function InfoSections({ sections }: { sections: readonly InfoSection[] }) {
  return sections.map((s, i) => (
    <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="scroll-mt-32">
      <h2 id={`${s.id}-title`} className="text-xl font-semibold text-[var(--at-text-strong)]">
        <span className="mr-2 text-[var(--at-muted)]" style={{ fontFamily: fontFamily.mono }}>{i + 1}.</span>{s.title}
      </h2>
      <div className="mt-3 space-y-3 leading-relaxed">
        {s.body.map((b, j) => typeof b === 'string'
          ? <p key={j}>{b}</p>
          : <ul key={j} className="list-disc space-y-1.5 pl-6 marker:text-[var(--at-muted)]">{b.list.map(item => <li key={item}>{item}</li>)}</ul>)}
      </div>
    </section>
  ));
}
