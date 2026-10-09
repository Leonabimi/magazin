// screens/lang-switch.tsx — Shqip / English. The choice is remembered on the
// device (see i18n.ts); switching reloads the app in that language.

import { LANGS, lang, setLang } from '../../i18n.ts'

export function LangSwitch({ className = "" }: { className?: string }) {
  return (
    <div className={`lang-switch ${className}`} role="group" aria-label="Language / Gjuha">
      {LANGS.map(l => (
        <button key={l.id} type="button" aria-pressed={lang === l.id} lang={l.id} onClick={() => setLang(l.id)}>{l.label}</button>
      ))}
    </div>
  );
}
