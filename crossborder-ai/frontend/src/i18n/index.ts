import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'

import en from './locales/en.json'
import zh from './locales/zh.json'
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_DETECTION_ORDER,
  LANGUAGE_STORAGE_KEY,
  normalizeLanguageCode,
} from './language'

const resources = {
  en: { translation: en },
  zh: { translation: zh },
}

const localeLoaders: Record<
  string,
  () => Promise<{ default: Record<string, unknown> }>
> = {
  ja: () => import('./locales/ja.json'),
  ko: () => import('./locales/ko.json'),
  es: () => import('./locales/es.json'),
  fr: () => import('./locales/fr.json'),
  de: () => import('./locales/de.json'),
  pt: () => import('./locales/pt.json'),
  ru: () => import('./locales/ru.json'),
}

const loadedLanguages = new Set(['zh', 'en'])

/** 非中英文语言在首次选择时再下载，避免入口包携带全部语言包。 */
export async function ensureLanguageResources(language: string): Promise<string> {
  const code = normalizeLanguageCode(language)
  if (loadedLanguages.has(code)) return code
  const loader = localeLoaders[code]
  if (!loader) return code
  const module = await loader()
  i18n.addResourceBundle(code, 'translation', module.default, true, true)
  loadedLanguages.add(code)
  return code
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: DEFAULT_LANGUAGE,
    detection: {
      order: [...LANGUAGE_DETECTION_ORDER],
      caches: ['localStorage'],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
    },
    interpolation: {
      escapeValue: false,
    },
  })
  .then(async () => {
    const current = normalizeLanguageCode(i18n.language)
    if (current === 'zh' || current === 'en') return
    await ensureLanguageResources(current)
    await i18n.changeLanguage(current)
  })

export default i18n
