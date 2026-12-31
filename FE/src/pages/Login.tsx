import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { Mail, Lock, User, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Icon } from '@iconify/react';
import { motion, AnimatePresence } from 'motion/react';
import { App } from 'antd';
import { Logo } from '@/components/Logo';
import { useAuth } from '@/auth/auth-context';
import { loginDestination } from '@/auth/permissions';
import { AuthRequestError, authRequest } from '@/auth/requests';
import { clearSignInNotice, peekSignInNotice } from '@/auth/session';
import PasswordRequirements from '@/components/PasswordRequirements';
import { checkNewPassword } from '@/features/profile-validation';
import { deadlineFrom, rememberOtpDeadline } from '@/features/otp-countdown';
import { translate, useLanguage, useT } from '@/i18n';
import LanguageSwitch from '@/components/LanguageSwitch';
import ThemeSwitch from '@/components/ThemeSwitch';
import { fontFamily } from '@/theme/fonts';
import { getSignInOptions, startGitHubSignIn, type SignInOptions } from '@/features/github-sign-in';



type FieldErrors = Partial<Record<'name' | 'email' | 'password' | 'confirmPassword', string>>;

const AuthPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const isRegister = location.pathname === '/register';
  const { message } = App.useApp();
  const { signIn } = useAuth();
  const t = useT();
  const language = useLanguage();

  // Form States
  // Read once and then forgotten, so it shows on the first visit only (the initializer may run twice in development).
  const [notice] = useState(peekSignInNotice);
  useEffect(() => { clearSignInNotice(); }, []);
  const [rememberMe, setRememberMe] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // UI States
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // What the server refused, shown in the form (not as a pop-up at the top of the window).
  const [formError, setFormError] = useState('');

  // What this server offers. Until it answers, or when an older one does not say, everything stays available.
  const [options, setOptions] = useState<SignInOptions | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void getSignInOptions(controller.signal).then(o => { if (!controller.signal.aborted) setOptions(o); });
    return () => controller.abort();
  }, []);

  const activeRequest = useRef<AbortController | null>(null);
  // A request still running is cancelled when the page goes away (only then: `t` changes on every render).
  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    document.title = translate(isRegister ? 'auth.title.register' : 'auth.title.signIn', undefined, language);
  }, [isRegister, language]);

  // Problems of one form do not carry over to the other.
  const clearErrors = () => { setFieldErrors({}); setFormError(''); };

  const validate = (): FieldErrors => {
    const errors: FieldErrors = {};

    if (isRegister && !name.trim()) {
      errors.name = t('auth.error.nameRequired');
    }

    if (!email.trim()) {
      errors.email = isRegister ? t('auth.error.emailRequired') : t('auth.error.loginRequired');
    } else if (isRegister && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = t('auth.error.emailInvalid');
    }

    if (!password) {
      errors.password = t('auth.error.passwordRequired');
    } else if (isRegister) {
      // The server's own rules, so an account is never refused after the form said it was fine.
      const rule = checkNewPassword(password);
      if (rule) errors.password = rule;
    }

    if (isRegister) {
      if (!confirmPassword) {
        errors.confirmPassword = t('auth.error.confirmRequired');
      } else if (password !== confirmPassword) {
        errors.confirmPassword = t('auth.error.mismatch');
      }
    }

    return errors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const errors = validate();
    setFieldErrors(errors);
    setFormError('');

    if (Object.keys(errors).length > 0) {
      // Each problem is written under its field; focus the first one.
      const field = Object.keys(errors)[0];
      document.getElementById(field === 'confirmPassword' ? 'auth-confirm-password' : `auth-${field}`)?.focus();
      return;
    }

    if (isLoading) return;
    setIsLoading(true);
    const controller = new AbortController();
    activeRequest.current = controller;

    try {
      const endpoint = isRegister ? 'register' : 'login';
      const body: Record<string, string> = isRegister
        ? { name: name.trim(), email: email.trim(), password, confirmPassword }
        : { email: email.trim(), password };

      const result = await authRequest(endpoint, body, controller.signal);

      if (isRegister) {
        message.success(t('auth.registered'));
        setPassword('');
        setConfirmPassword('');
        rememberOtpDeadline(email.trim(), deadlineFrom(result.expiresAt));
        navigate('/verify-email', { state: { email: email.trim(), from: location.state?.from } });
      } else {
        if (!result.accessToken || !result.refreshToken) {
          throw new Error(t('auth.error.noTokens'));
        }

        const user = await signIn({ accessToken: result.accessToken, refreshToken: result.refreshToken }, rememberMe);
        message.success(t('auth.signedIn'));
        const requested = typeof location.state?.from === 'string' ? location.state.from : undefined;
        navigate(loginDestination(user.role, requested), { replace: true });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const text = error instanceof Error ? error.message : t('auth.error.generic');
      // Which field a server problem belongs to is read from its English wording (the shown text may be translated).
      const raw = error instanceof AuthRequestError ? error.raw : text;
      if (isRegister && /^password/i.test(raw)) setFieldErrors({ password: text });
      else if (isRegister && /email/i.test(raw)) setFieldErrors({ email: text });
      else setFormError(text);
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  };

  return (
    <div
      className="min-h-dvh at-home bg-[var(--at-page)] text-[var(--at-text)] flex flex-col md:flex-row"
      style={{ fontFamily: fontFamily.sans }}
    >

      {/* Left Panel - Authentication */}
      <div className="w-full md:w-[40%] flex flex-col relative z-10 bg-[var(--at-page)] border-b md:border-b-0 md:border-r border-[var(--at-line)] shadow-2xl min-h-dvh">

        <div className="flex-1 flex flex-col p-6 lg:p-10 xl:px-12 xl:py-8 max-w-xl w-full mx-auto justify-between">

          {/* Header & Logo */}
          <div className="mb-8 flex shrink-0 items-start justify-between gap-4"><Logo tagline={t('auth.tagline')} /><div className="flex items-center gap-2"><ThemeSwitch /><LanguageSwitch /></div></div>

          {/* Mobile-only compact value prop (Right Panel's content is md:flex only) */}
          <div className="md:hidden mb-8 shrink-0 border border-[var(--at-line)] bg-[var(--at-panel)]/60 p-4">
            <p className="text-lg font-bold tracking-tight text-[var(--at-text-strong)] leading-snug">
              {t('auth.pitch.lead')}{" "}
              <span
                className="at-headline-gradient bg-clip-text text-transparent"
                style={{ fontFamily: fontFamily.mono }}
              >
                {t('auth.pitch.evolves')}
              </span>
            </p>
            <p className="mt-1.5 text-xs text-[var(--at-muted)] font-light leading-relaxed">
              {t('auth.pitch.mobile')}
            </p>
          </div>

          {/* Form Area */}
          <div className="flex-1 flex flex-col justify-center">
            
            <AnimatePresence mode="wait">
              <motion.div
                key={isRegister ? 'register' : 'login'}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
              >
                <div className="mb-8">
                  <h1 className="text-3xl font-bold tracking-tight text-[var(--at-text-strong)] mb-2">
                    {isRegister ? t('auth.heading.register') : t('auth.heading.signIn')}
                  </h1>
                  <p className="text-[var(--at-muted)] text-sm font-light">
                    {isRegister
                      ? t('auth.sub.register')
                      : t('auth.sub.signIn')}
                  </p>
                </div>

                {!isRegister && notice && (
                  <p role="status" className="mb-4 rounded border border-[var(--at-success)]/30 bg-[var(--at-success)]/10 px-3 py-2 text-sm text-[var(--at-success)]">{notice}</p>
                )}

                <form onSubmit={handleSubmit} noValidate className="space-y-4">

                  {isRegister && (
                    <div className="space-y-1.5">
                      <label htmlFor="auth-name" className="at-label text-[var(--at-muted)] uppercase block" style={{ fontFamily: fontFamily.mono }}>{t('auth.field.name')}</label>
                      <div className="relative group">
                        <input
                          id="auth-name"
                          name="name"
                          autoComplete="name"
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          disabled={isLoading}
                          placeholder="Jane Doe"
                          aria-invalid={!!fieldErrors.name}
                          aria-describedby={fieldErrors.name ? 'auth-name-error' : undefined}
                          className={`w-full h-11 bg-[var(--at-panel)] border pl-10 pr-4 text-sm text-[var(--at-text-strong)] placeholder:text-[var(--at-muted)] focus:outline-none transition-colors disabled:opacity-50 ${
                            fieldErrors.name ? 'border-[var(--at-danger)]/60 focus:border-[var(--at-danger)]' : 'border-[var(--at-line)] focus:border-[var(--at-accent)]'
                          }`}
                        />
                        <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--at-muted)] group-focus-within:text-[var(--at-link)] transition-colors" />
                      </div>
                      {fieldErrors.name && (
                        <p id="auth-name-error" role="alert" className="text-xs text-[var(--at-danger)]">{fieldErrors.name}</p>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="auth-email" className="at-label text-[var(--at-muted)] uppercase block" style={{ fontFamily: fontFamily.mono }}>{isRegister ? t('auth.field.email') : t('auth.field.login')}</label>
                    <div className="relative group">
                      <input
                        id="auth-email"
                          name="email"
                          autoComplete="email"
                        type={isRegister ? "email" : "text"}
                        spellCheck={false}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={isLoading}
                        placeholder={isRegister ? "developer@archtime.io" : t('auth.field.loginPlaceholder')}
                        aria-invalid={!!fieldErrors.email}
                        aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                        className={`w-full h-11 bg-[var(--at-panel)] border pl-10 pr-4 text-sm text-[var(--at-text-strong)] placeholder:text-[var(--at-muted)] focus:outline-none transition-colors disabled:opacity-50 ${
                          fieldErrors.email ? 'border-[var(--at-danger)]/60 focus:border-[var(--at-danger)]' : 'border-[var(--at-line)] focus:border-[var(--at-accent)]'
                        }`}
                      />
                      <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--at-muted)] group-focus-within:text-[var(--at-link)] transition-colors" />
                    </div>
                    {fieldErrors.email && (
                      <p id="auth-email-error" role="alert" className="text-xs text-[var(--at-danger)]">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="auth-password" className="at-label text-[var(--at-muted)] uppercase block" style={{ fontFamily: fontFamily.mono }}>{t('auth.field.password')}</label>
                    </div>
                    <div className="relative group">
                      <input
                        id="auth-password"
                          name="password"
                          autoComplete={isRegister ? 'new-password' : 'current-password'}
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        disabled={isLoading}
                        placeholder="••••••••"
                        aria-invalid={!!fieldErrors.password}
                        aria-describedby={[fieldErrors.password && 'auth-password-error', isRegister && 'auth-password-rules'].filter(Boolean).join(' ') || undefined}
                        data-ms-reveal="false"
                        className={`w-full h-11 bg-[var(--at-panel)] border pl-10 pr-10 text-sm text-[var(--at-text-strong)] placeholder:text-[var(--at-muted)] focus:outline-none transition-colors tracking-wide disabled:opacity-50 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden [&::-webkit-textfield-decoration-container]:hidden [&::-webkit-credentials-auto-fill-button]:hidden [&::-webkit-contacts-auto-fill-button]:hidden ${
                          fieldErrors.password ? 'border-[var(--at-danger)]/60 focus:border-[var(--at-danger)]' : 'border-[var(--at-line)] focus:border-[var(--at-accent)]'
                        }`}
                      />
                      <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--at-muted)] group-focus-within:text-[var(--at-link)] transition-colors" />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--at-muted)] hover:text-[var(--at-muted)] transition-colors focus:outline-none focus-visible:text-[var(--at-link)]"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>

                    {fieldErrors.password && (
                      <p id="auth-password-error" role="alert" className="text-xs text-[var(--at-danger)]">{fieldErrors.password}</p>
                    )}

                    {isRegister && <PasswordRequirements id="auth-password-rules" password={password} />}
                  </div>

                  {isRegister && (
                    <div className="space-y-1.5">
                      <label htmlFor="auth-confirm-password" className="at-label text-[var(--at-muted)] uppercase block" style={{ fontFamily: fontFamily.mono }}>{t('auth.field.confirmPassword')}</label>
                      <div className="relative group">
                        <input
                          id="auth-confirm-password"
                          name="confirmPassword"
                          autoComplete="new-password"
                          type={showPassword ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          disabled={isLoading}
                          placeholder="••••••••"
                          aria-invalid={!!fieldErrors.confirmPassword}
                          aria-describedby={fieldErrors.confirmPassword ? 'auth-confirm-password-error' : undefined}
                          className={`w-full h-11 bg-[var(--at-panel)] border pl-10 pr-4 text-sm text-[var(--at-text-strong)] placeholder:text-[var(--at-muted)] focus:outline-none transition-colors tracking-wide disabled:opacity-50 ${
                            fieldErrors.confirmPassword ? 'border-[var(--at-danger)]/60 focus:border-[var(--at-danger)]' : 'border-[var(--at-line)] focus:border-[var(--at-accent)]'
                          }`}
                        />
                        <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--at-muted)] group-focus-within:text-[var(--at-link)] transition-colors" />
                      </div>
                      {fieldErrors.confirmPassword && (
                        <p id="auth-confirm-password-error" role="alert" className="text-xs text-[var(--at-danger)]">{fieldErrors.confirmPassword}</p>
                      )}
                    </div>
                  )}

                  {!isRegister && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <input
                        type="checkbox"
                        id="remember" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)}
                        className="w-3.5 h-3.5 border-[var(--at-line)] bg-[var(--at-panel)] text-[var(--at-link)] focus:ring-[var(--at-accent)] focus:ring-offset-0 focus:ring-offset-[var(--at-page)] cursor-pointer"
                      />
                      <label htmlFor="remember" className="text-sm text-[var(--at-muted)] cursor-pointer select-none">{t('auth.remember')}</label>
                      <Link to="/forgot-password" className="ml-auto text-sm text-[var(--at-link)] hover:underline">{t('auth.forgot')}</Link>
                    </div>
                  )}

                  {isRegister && options?.email === false && (
                    <p role="status" className="rounded border border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-2 text-sm text-[var(--at-muted)]">{t('auth.emailOff')}</p>
                  )}

                  {formError && (
                    <p role="alert" className="rounded border border-[var(--at-danger)]/40 bg-[var(--at-danger)]/10 px-3 py-2 text-sm text-[var(--at-danger-text)]">{formError}</p>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-11 bg-[var(--at-fill)] hover:bg-[var(--at-fill-hover)] text-[var(--at-on-fill)] font-bold uppercase tracking-widest text-xs mt-6 transition-colors flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed focus:outline-none"
                    style={{ fontFamily: fontFamily.mono }}
                  >
                    {isLoading ? (
                      <Loader2 size={16} className="animate-spin motion-reduce:animate-none" />
                    ) : (
                      isRegister ? t('auth.submit.register') : t('auth.submit.signIn')
                    )}
                  </button>
                  {isRegister && (
                    <p className="text-center text-xs leading-relaxed text-[var(--at-muted)]">
                      {t.rich('auth.agree', {
                        terms: <Link key="terms" to="/terms" className="text-[var(--at-link)] hover:text-[var(--at-glow)]">{t('info.terms')}</Link>,
                        privacy: <Link key="privacy" to="/privacy" className="text-[var(--at-link)] hover:text-[var(--at-glow)]">{t('info.privacy')}</Link>,
                      })}
                    </p>
                  )}
                </form>
                {!isRegister && <Link to="/verify-email" state={{ email: email.trim(), from: location.state?.from }} className="block mt-4 text-center text-xs text-[var(--at-link)]">{t('auth.activate')}</Link>}

                <div className="flex items-center gap-4 my-6 opacity-70">
                  <div className="h-[1px] flex-1 bg-[var(--at-line)]"></div>
                  <span className="at-label text-[var(--at-muted)]">{t('auth.or')}</span>
                  <div className="h-[1px] flex-1 bg-[var(--at-line)]"></div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    startGitHubSignIn({ rememberMe, from: typeof location.state?.from === 'string' ? location.state.from : undefined })
                      .catch(() => { message.error(t('auth.error.storage')); });
                  }}
                  disabled={isLoading || options?.github === false}
                  aria-describedby={options?.github === false ? 'auth-github-off' : undefined}
                  className="w-full h-11 flex items-center justify-center gap-3 px-4 bg-[var(--at-panel)] hover:bg-[var(--at-panel-2)] border border-[var(--at-line)] transition-colors text-[var(--at-text-strong)] text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:border-[var(--at-accent)]"
                >
                  <Icon icon="mdi:github" width="18" height="18" />
                  {t('auth.github')}
                </button>
                {options?.github === false && <p id="auth-github-off" className="mt-2 text-center text-xs text-[var(--at-muted)]">{t('auth.githubOff')}</p>}

                {/* Account Toggle */}
                <div className="mt-8 text-center text-sm text-[var(--at-muted)]">
                  {isRegister ? (
                    <>
                      {t('auth.haveAccount')}{' '}
                      <Link to="/login" onClick={clearErrors} className="text-[var(--at-link)] hover:text-[var(--at-glow)] transition-colors font-medium">
                        {t('auth.toSignIn')}
                      </Link>
                    </>
                  ) : (
                    <>
                      {t('auth.noAccount')}{' '}
                      <Link to="/register" onClick={clearErrors} className="text-[var(--at-link)] hover:text-[var(--at-glow)] transition-colors font-medium">
                        {t('auth.toRegister')}
                      </Link>
                    </>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Footer */}
          <div className="flex flex-col sm:flex-row items-center justify-between at-caption text-[var(--at-muted)] shrink-0 mt-auto pt-6" style={{ fontFamily: fontFamily.mono }}>
            <div className="flex items-center gap-2 mb-4 sm:mb-0">
              <Lock size={12} className="text-[var(--at-link)]" />
              <span>{t('auth.footer.grounded')}</span>
            </div>
            <nav className="flex gap-4" aria-label={t('info.nav')}>
              <Link to="/faq" className="transition-colors hover:text-[var(--at-text-strong)]">{t('info.faq')}</Link>
              <span aria-hidden="true">•</span>
              <Link to="/support" className="transition-colors hover:text-[var(--at-text-strong)]">{t('info.support')}</Link>
              <span aria-hidden="true">•</span>
              <Link to="/privacy" className="transition-colors hover:text-[var(--at-text-strong)]">{t('info.privacy')}</Link>
            </nav>
          </div>

        </div>
      </div>

      {/* Right Panel - Product Visual */}
      <div className="flex-1 hidden md:flex flex-col relative z-0 p-6 lg:p-10 xl:px-12 xl:py-8 h-screen overflow-hidden">
        
        {/* Subtle Background Pattern */}
        <div className="absolute inset-0 z-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: 'radial-gradient(var(--at-text) 1px, transparent 1px)', backgroundSize: '24px 24px' }}></div>
        
        <div className="relative z-10 h-full flex flex-col justify-between max-w-4xl mx-auto w-full">
          
          {/* Header Content */}
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-[var(--at-panel)]/80 border border-[var(--at-line)] backdrop-blur-sm mb-8">
              <div className="w-1.5 h-1.5 rounded-full bg-[var(--at-glow)]"></div>
              <span className="at-caption text-[var(--at-link)] tracking-wider font-semibold" style={{ fontFamily: fontFamily.mono }}>ARCHTIME OBSERVATORY</span>
            </div>

            <h2 className="text-4xl lg:text-5xl font-bold tracking-tight text-[var(--at-text-strong)] mb-4 leading-[1.1]">
              {t('auth.pitch.lead')}{" "}
              <span
                className="at-headline-gradient bg-clip-text text-transparent"
                style={{ fontFamily: fontFamily.mono }}
              >
                {t('auth.pitch.evolves')}
              </span>
            </h2>
            <p className="text-[var(--at-muted)] text-base leading-relaxed max-w-xl font-light">
              {t('auth.pitch.body')}
            </p>
          </div>

          {/* Architectural Visualization */}
          <div className="flex-1 my-4 relative flex flex-col w-full min-h-0">
            <div className="w-full h-full relative border border-[var(--at-line)] bg-[var(--at-page)] overflow-hidden flex flex-col p-6">

              {/* Top Header of Diagram */}
              <div className="flex justify-between items-center z-20 mb-8" style={{ fontFamily: fontFamily.mono }}>
                <div className="flex items-center gap-2">
                  <div className="text-[var(--at-link)] flex items-center">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                  </div>
                  <span className="text-sm text-[var(--at-muted)] font-medium tracking-widest">{t('auth.visual.range')}</span>
                  <span className="text-sm text-[var(--at-text-strong)] font-bold">rev-8e41..HEAD</span>
                </div>
                <div className="flex items-center gap-4">
                  <div className="px-3 py-1.5 bg-[var(--at-accent)]/10 border border-[var(--at-accent)]/20 text-[var(--at-link)] text-xs font-bold">
                    Java AST Analyzed
                  </div>
                  <span className="text-sm text-[var(--at-muted)]">{t('auth.visual.eras')}</span>
                </div>
              </div>

              {/* Eras Header */}
              <div className="grid grid-cols-4 w-full mb-6 z-20 px-4" style={{ fontFamily: fontFamily.mono }}>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-[var(--at-muted)]"></div>
                  <span className="text-xs text-[var(--at-muted)]">01 Monolith</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-[var(--at-warn)]"></div>
                  <span className="text-xs text-[var(--at-muted)]">02 Modular Core</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-[var(--at-accent)] opacity-50"></div>
                  <span className="text-xs text-[var(--at-muted)]">03 Service Extract</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-[var(--at-glow)] shadow-[0_0_8px_var(--at-glow)]"></div>
                  <span className="text-xs text-[var(--at-glow)] font-bold">04 Distributed</span>
                </div>
              </div>

              {/* Main Graph Area */}
              <div className="flex-1 relative w-full h-full">

                {/* Pure SVG Graph for Perfect Alignment */}
                <svg viewBox="0 0 1000 400" className="at-illustration w-full h-full" preserveAspectRatio="xMidYMid meet">
                  <defs>
                    <linearGradient id="grad-cyan" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#c9d7f2" stopOpacity="0.5" />
                      <stop offset="100%" stopColor="#eaf1ff" />
                    </linearGradient>
                    <filter id="glow-line" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="3" result="blur" />
                      <feComposite in="SourceGraphic" in2="blur" operator="over" />
                    </filter>
                    <filter id="glow-box" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="4" result="blur" />
                      <feComposite in="SourceGraphic" in2="blur" operator="over" />
                    </filter>
                    <filter id="glow-dot" x="-50%" y="-50%" width="200%" height="200%">
                      <feGaussianBlur stdDeviation="2" result="blur" />
                      <feComposite in="SourceGraphic" in2="blur" operator="over" />
                    </filter>
                  </defs>

                  {/* Grid Lines */}
                  <g stroke="#4a5662" strokeWidth="1" strokeDasharray="4 4" opacity="0.4">
                    <line x1="225" y1="0" x2="225" y2="400" />
                    <line x1="475" y1="0" x2="475" y2="400" />
                    <line x1="725" y1="0" x2="725" y2="400" />
                  </g>

                  {/* Connection Lines (Bezier Curves) */}
                  <g fill="none" strokeWidth="2">
                    {/* Monolith to Modular */}
                    <path d="M 150 200 C 220 200, 220 121, 300 121" stroke="#4a5662" />
                    <path d="M 150 200 C 220 200, 220 281, 300 281" stroke="#4a5662" />
                    <path d="M 150 200 L 300 200" stroke="#4a5662" strokeDasharray="4 4" opacity="0.5" />

                    {/* Modular to Extract */}
                    <path d="M 420 121 C 480 121, 490 101, 550 101" stroke="#c9d7f2" opacity="0.6" />
                    <path d="M 420 121 C 480 121, 490 201, 550 201" stroke="#c9d7f2" opacity="0.6" />
                    <path d="M 420 281 C 480 281, 490 201, 550 201" stroke="#c9d7f2" opacity="0.6" />
                    <path d="M 420 281 C 480 281, 490 301, 550 301" stroke="#c9d7f2" opacity="0.6" />

                    {/* Dotted cross connection */}
                    <path d="M 420 121 L 550 201" stroke="#9db3dc" strokeDasharray="4 4" opacity="0.8" />

                    {/* Extract to Distributed */}
                    <path d="M 680 101 C 740 101, 740 71, 800 71" stroke="url(#grad-cyan)" filter="url(#glow-line)" opacity="0.9" />
                    <path d="M 680 101 C 740 101, 740 151, 800 151" stroke="url(#grad-cyan)" filter="url(#glow-line)" opacity="0.9" />

                    <path d="M 680 201 C 740 201, 740 71, 800 71" stroke="url(#grad-cyan)" filter="url(#glow-line)" opacity="0.4" />

                    <path d="M 680 301 C 740 301, 740 251, 800 251" stroke="url(#grad-cyan)" filter="url(#glow-line)" opacity="0.9" />
                    <path d="M 680 301 C 740 301, 740 331, 800 331" stroke="#c9d7f2" opacity="0.6" />

                    {/* End lines on far right (Connections to dots) */}
                    <path d="M 940 71 C 960 71, 960 111, 980 111" stroke="#eaf1ff" filter="url(#glow-line)" opacity="0.6" />
                    <path d="M 940 151 C 960 151, 960 111, 980 111" stroke="#eaf1ff" filter="url(#glow-line)" opacity="0.6" />

                    <path d="M 940 251 C 960 251, 960 291, 980 291" stroke="#eaf1ff" filter="url(#glow-line)" opacity="0.6" />
                    <path d="M 940 331 C 960 331, 960 291, 980 291" stroke="#c9d7f2" opacity="0.6" />

                    <circle cx="980" cy="111" r="6" fill="#1f272e" stroke="#eaf1ff" strokeWidth="2" />
                    <circle cx="980" cy="111" r="2" fill="#eaf1ff" filter="url(#glow-dot)" />
                    <circle cx="980" cy="291" r="6" fill="#1f272e" stroke="#c9d7f2" strokeWidth="2" />
                    <circle cx="980" cy="291" r="2" fill="#c9d7f2" />
                  </g>

                  {/* Floating Badges (AST, Commit) */}
                  <g transform="translate(550, 20)">
                    <rect x="0" y="0" width="130" height="24" fill="#9db3dc" fillOpacity="0.05" stroke="#9db3dc" strokeOpacity="0.3" />
                    <circle cx="12" cy="12" r="3.5" fill="#9db3dc" />
                    <text x="22" y="16" fill="#93c5fd" fontSize="10" fontFamily="monospace">AST Dependency Graph</text>
                  </g>
                  <g transform="translate(810, 20)">
                    <rect x="0" y="0" width="120" height="24" fill="#252e36" stroke="#4a5662" />
                    <circle cx="12" cy="12" r="3.5" fill="#c9d7f2" />
                    <text x="22" y="16" fill="#b4c0ce" fontSize="10" fontFamily="monospace">commit #4f82a9d</text>
                  </g>

                  {/* Nodes */}

                  {/* Monolith */}
                  <g transform="translate(40, 175)">
                    <rect width="110" height="50" fill="#1f272e" stroke="#4a5662" strokeWidth="1.5" />
                    <text x="55" y="20" fill="#7d8996" fontSize="10" fontFamily="monospace" textAnchor="middle">v1.0-mono</text>
                    <circle cx="55" cy="30" r="3.5" fill="#7d8996" />
                    <text x="55" y="44" fill="#b4c0ce" fontSize="11" fontFamily="monospace" fontWeight="bold" textAnchor="middle">app-core</text>
                  </g>

                  {/* Modular */}
                  <g transform="translate(300, 105)">
                    <rect width="120" height="32" fill="#1f272e" stroke="#4a5662" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#c9d7f2" />
                    <text x="28" y="20" fill="#b4c0ce" fontSize="11" fontFamily="monospace" fontWeight="bold">domain-lib</text>
                  </g>
                  <g transform="translate(300, 265)">
                    <rect width="120" height="32" fill="#1f272e" stroke="#4a5662" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#7d8996" />
                    <text x="28" y="20" fill="#b4c0ce" fontSize="11" fontFamily="monospace" fontWeight="bold">persistence</text>
                  </g>

                  {/* Extract */}
                  <g transform="translate(550, 85)">
                    <rect width="130" height="32" fill="#1f272e" stroke="#c9d7f2" strokeOpacity="0.4" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#9db3dc" />
                    <text x="28" y="20" fill="#eef2f8" fontSize="11" fontFamily="monospace" fontWeight="bold">auth-service</text>
                  </g>
                  <g transform="translate(550, 185)">
                    <rect width="130" height="32" fill="#1f272e" stroke="#c9d7f2" strokeOpacity="0.4" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#c9d7f2" />
                    <text x="28" y="20" fill="#eef2f8" fontSize="11" fontFamily="monospace" fontWeight="bold">gateway-api</text>
                  </g>
                  <g transform="translate(550, 285)">
                    <rect width="130" height="32" fill="#1f272e" stroke="#4a5662" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#7d8996" />
                    <text x="28" y="20" fill="#b4c0ce" fontSize="11" fontFamily="monospace" fontWeight="bold">data-store</text>
                  </g>

                  {/* Distributed (Glowing) */}
                  <g transform="translate(800, 55)">
                    <rect width="140" height="32" fill="#1f272e" stroke="#eaf1ff" strokeWidth="1.5" filter="url(#glow-box)" opacity="0.5" />
                    <rect width="140" height="32" fill="#1f272e" stroke="#eaf1ff" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#eaf1ff" filter="url(#glow-dot)" />
                    <text x="28" y="20" fill="#eaf1ff" fontSize="11" fontFamily="monospace" fontWeight="bold">order-service</text>
                  </g>
                  <g transform="translate(800, 135)">
                    <rect width="140" height="32" fill="#1f272e" stroke="#eaf1ff" strokeWidth="1.5" filter="url(#glow-box)" opacity="0.5" />
                    <rect width="140" height="32" fill="#1f272e" stroke="#eaf1ff" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#eaf1ff" filter="url(#glow-dot)" />
                    <text x="28" y="20" fill="#eaf1ff" fontSize="11" fontFamily="monospace" fontWeight="bold">payment-service</text>
                  </g>
                  <g transform="translate(800, 235)">
                    <rect width="140" height="32" fill="#1f272e" stroke="#eaf1ff" strokeWidth="1.5" filter="url(#glow-box)" opacity="0.5" />
                    <rect width="140" height="32" fill="#1f272e" stroke="#eaf1ff" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#eaf1ff" filter="url(#glow-dot)" />
                    <text x="28" y="20" fill="#eaf1ff" fontSize="11" fontFamily="monospace" fontWeight="bold">inventory-service</text>
                  </g>
                  <g transform="translate(800, 315)">
                    <rect width="140" height="32" fill="#1f272e" stroke="#4a5662" strokeWidth="1.5" />
                    <circle cx="15" cy="16" r="4" fill="#7d8996" />
                    <text x="28" y="20" fill="#b4c0ce" fontSize="11" fontFamily="monospace" fontWeight="bold">event-bus</text>
                  </g>

                </svg>
              </div>

              {/* Bottom Info Bar */}
              <div className="flex items-center gap-4 mt-6 z-20" style={{ fontFamily: fontFamily.mono }}>
                <div className="px-4 py-2 bg-[var(--at-panel)] border border-[var(--at-line)] text-sm text-[var(--at-muted)]">
                  {t('auth.visual.delta')}
                </div>
                <div className="px-4 py-2 bg-[var(--at-accent)]/20 border border-[var(--at-accent)]/30 text-sm text-[var(--at-link)] font-bold">
                  {t('auth.visual.detected')}
                </div>
              </div>
            </div>
          </div>

          {/* Feature Indicators */}
          <div className="grid grid-cols-3 gap-6 shrink-0 border-t border-[var(--at-line)] pt-6">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-[var(--at-link)] font-semibold" style={{ fontFamily: fontFamily.mono }}>01</span>
              <h3 className="text-[var(--at-text-strong)] text-sm font-medium [font-family:inherit] [letter-spacing:inherit]">{t('auth.feature.mining.title')}</h3>
              <p className="text-[var(--at-muted)] text-xs leading-relaxed font-light">{t('auth.feature.mining.body')}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-[var(--at-warn)] font-semibold" style={{ fontFamily: fontFamily.mono }}>02</span>
              <h3 className="text-[var(--at-text-strong)] text-sm font-medium [font-family:inherit] [letter-spacing:inherit]">{t('auth.feature.evolution.title')}</h3>
              <p className="text-[var(--at-muted)] text-xs leading-relaxed font-light">{t('auth.feature.evolution.body')}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-[var(--at-glow)] font-semibold" style={{ fontFamily: fontFamily.mono }}>03</span>
              <h3 className="text-[var(--at-text-strong)] text-sm font-medium [font-family:inherit] [letter-spacing:inherit]">{t('auth.feature.ai.title')}</h3>
              <p className="text-[var(--at-muted)] text-xs leading-relaxed font-light">{t('auth.feature.ai.body')}</p>
            </div>
          </div>

        </div>
      </div>

      <style>{`
        ::-webkit-scrollbar {
          width: 8px;
        }
        ::-webkit-scrollbar-track {
          background: var(--at-page);
        }
        ::-webkit-scrollbar-thumb {
          background: var(--at-line-strong);
        }
        ::-webkit-scrollbar-thumb:hover {
          background: var(--at-muted);
        }
        input[type="password"]::-ms-reveal,
        input[type="password"]::-ms-clear,
        input[type="password"]::-webkit-textfield-decoration-container,
        input[type="password"]::-webkit-credentials-auto-fill-button,
        input[type="password"]::-webkit-contacts-auto-fill-button {
          display: none !important;
          visibility: hidden !important;
        }
      `}</style>
    </div>
  );
};

export default AuthPage;
