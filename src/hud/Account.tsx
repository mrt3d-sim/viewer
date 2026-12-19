import { LogIn, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import type { AppConfig } from '../config';
import { useI18n } from '../i18n/I18nProvider';
import { signInUrl } from '../session/session';
import { useSessionContext } from '../session/SessionProvider';
import { useReturnUrl } from '../session/useSession';
import { useAppLink } from './useAppLink';

/** "Masuk": the sign-in page of auth, which comes back to this view. Nothing without an auth service. */
export function SignInLink({ config, className, icon = false }: { config: AppConfig; className: string; icon?: boolean }) {
  const { t } = useI18n();
  const link = useAppLink();
  const here = useReturnUrl();
  if (!config.authUrl) return null;
  return (
    <a className={className} href={link(signInUrl(config.authUrl, here))}>
      {icon ? <LogIn size={18} aria-hidden="true" /> : null}
      {t('account.sign_in')}
    </a>
  );
}

/** Who is signed in, after language and theme (decision 225): the name, the admin for those who may open it, and the way out. */
export function Account({ config }: { config: AppConfig }) {
  const { t } = useI18n();
  const link = useAppLink();
  const here = useReturnUrl();
  const { user } = useSessionContext();
  if (user === undefined) return null;
  if (user === null) return <SignInLink config={config} className="header-control account-tool" icon />;
  return (
    <>
      <a
        className="header-control account-tool account-name"
        href={link(`${config.authUrl}/account`)}
        title={user.display_name}
        aria-label={t('account.name', { name: user.display_name })}
      >
        <UserRound size={18} aria-hidden="true" />
        <span className="account-label">{user.display_name}</span>
      </a>
      {user.admin_url ? (
        <a className="header-control account-tool" href={link(user.admin_url)} aria-label={t('account.admin')} title={t('account.admin')}>
          <ShieldCheck size={18} aria-hidden="true" />
          <span className="account-label">{t('account.admin')}</span>
        </a>
      ) : null}
      <form method="post" action={`${config.authUrl}/v1/session/sign-out`}>
        <input type="hidden" name="return_to" value={here} />
        <button type="submit" className="header-control account-tool" aria-label={t('account.sign_out')} title={t('account.sign_out')}>
          <LogOut size={18} aria-hidden="true" />
          <span className="account-label">{t('account.sign_out')}</span>
        </button>
      </form>
    </>
  );
}
