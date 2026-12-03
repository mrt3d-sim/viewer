import type { ReactNode } from 'react';
import { DisclaimerBar } from '../hud/DisclaimerBar';
import { I18nProvider } from '../i18n/I18nProvider';
import { ErrorBoundary } from './ErrorBoundary';
import { ErrorPanel } from './ErrorPanel';
import { logError } from './logError';

/** Last resort around the whole app; its fallback brings its own language provider and disclaimer. */
export function AppBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      onError={(error) => logError('app', error)}
      fallback={
        <I18nProvider>
          <div className="app app-fallback">
            <div className="app-fallback-body">
              <ErrorPanel titleKey="error.app.title" bodyKey="error.app.body" />
            </div>
            <DisclaimerBar />
          </div>
        </I18nProvider>
      }
    >
      {children}
    </ErrorBoundary>
  );
}
