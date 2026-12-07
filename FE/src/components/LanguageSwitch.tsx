import { useAuth } from '@/auth/auth-context';
import { LANGUAGES, setLanguage, useLanguage, useT, type Language } from '@/i18n';

/**
 * EN | VI, beside the theme button: on the landing and sign-in pages, and in the app's header (`size="lg"` there, to
 * match the header's buttons). Each option is written in its own language and marked as pressed when current. The
 * choice is kept in this browser, so signing in keeps it; someone signed in has it saved to their account too, as on
 * the Settings page.
 */
export default function LanguageSwitch({ className = '', size = 'sm' }: { className?: string; size?: 'sm' | 'lg' }) {
  const language = useLanguage();
  const t = useT();
  const { user, updateUser } = useAuth();
  const large = size === 'lg';
  const choose = async (next: Language) => {
    await setLanguage(next);
    if (!user) return;
    // Loaded only now: the landing page carries this switch and must stay small for signed-out visitors.
    try {
      const { saveAccountLanguage } = await import('@/features/profile-api');
      await saveAccountLanguage(next);
      updateUser({ language: next });
    } catch { /* kept in this browser; Settings can save it later */ }
  };
  return <div role="group" aria-label={t('language.switchTo')} className={`inline-flex shrink-0 items-center rounded-full border border-[var(--at-line)] font-semibold tracking-widest ${large ? 'h-11 bg-[var(--at-panel)] p-1 text-xs' : 'bg-[var(--at-panel)]/70 p-0.5 text-[11px]'} ${className}`}>
    {LANGUAGES.map(option => {
      const active = option.code === language;
      return <button key={option.code} type="button" lang={option.code} aria-pressed={active} title={option.name}
        onClick={() => { if (!active) void choose(option.code); }}
        className={`rounded-full transition-colors ${large ? 'h-full px-3' : 'px-2.5 py-1'} ${active ? 'bg-[var(--at-fill)] text-[var(--at-on-fill)]' : 'text-[var(--at-muted)] hover:text-[var(--at-text-strong)]'}`}>
        <span aria-hidden="true">{option.short}</span><span className="sr-only">{option.name}</span>
      </button>;
    })}
  </div>;
}
