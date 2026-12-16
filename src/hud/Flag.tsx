import { useId } from 'react';
import type { Lang } from '../i18n/I18nProvider';

/** Inline SVG flags (emoji flags do not render on Windows); decorative, the language name carries the meaning. */
export function Flag({ lang }: { lang: Lang }) {
  const clip = useId();
  return (
    <svg className="flag" viewBox={lang === 'id' ? '0 0 3 2' : '0 0 60 30'} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {lang === 'id' ? (
        <>
          <rect width="3" height="1" fill="#CE1126" />
          <rect y="1" width="3" height="1" fill="#FFFFFF" />
        </>
      ) : (
        <>
          <clipPath id={clip}>
            <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
          </clipPath>
          <rect width="60" height="30" fill="#012169" />
          <path d="M0,0 L60,30 M60,0 L0,30" stroke="#FFFFFF" strokeWidth="6" />
          <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${clip})`} stroke="#C8102E" strokeWidth="4" />
          <path d="M30,0 v30 M0,15 h60" stroke="#FFFFFF" strokeWidth="10" />
          <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
        </>
      )}
    </svg>
  );
}
