// screens/lang-switch.tsx — Shqip / Srpski / English. The choice is remembered on the
// device (see i18n.ts); switching reloads the app in that language.

import { LANGS, lang, setLang } from '../../i18n.ts'

export function LangSwitch({ className = "" }: { className?: string }) {
  return (
    <div className={`lang-switch ${className}`} role="group" aria-label="Language / Gjuha / Jezik">
      {LANGS.map(l => (
        <button key={l.id} type="button" aria-pressed={lang === l.id} lang={l.id === 'sr' ? 'sr-Latn' : l.id} onClick={() => setLang(l.id)}>{l.label}</button>
      ))}
    </div>
  );
}
