/** 公开出海验证页：按目标市场语言展示真实产品信息并收集意向。 */
import { FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react'
import apiClient from '@/api/client'
import { BrandMark } from '@/components/brand/BrandMark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  getMarketDisplayName,
  getPublicValidationCopy,
  publicValidationIntlLocale,
} from '@/lib/validation/publicValidationI18n'
import {
  containsHanText,
  resolveLandingDisplayCopy,
} from '@/lib/validation/validationWorkspace'

interface PublicValidationPageData {
  public_id: string
  experiment_id: string
  title: string
  headline: string
  description: string
  cta_label: string
  cta_type: string
  hero_image_url: string | null
  privacy_note: string
  product_name: string
  product_type: string
  market: string
  language: string
  price_amount: number
  price_currency: string
  evidence_target: string
  published_at: string | null
}

function eventKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function formatPrice(
  amount: number,
  currency: string,
  language: string,
): string {
  try {
    return new Intl.NumberFormat(publicValidationIntlLocale(language), {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'JPY' ? 0 : 2,
    }).format(amount)
  } catch {
    return `${currency} ${amount}`
  }
}

export default function PublicValidationPage() {
  const { publicId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const viewSent = useRef(false)
  // 广告落地页透传的第一方点击标识，服务端仍会再次校验归属和有效期。
  const clickId = (searchParams.get('veya_click_id') || '').trim().slice(0, 255)
  const [page, setPage] = useState<PublicValidationPageData | null>(null)
  const [pageLoading, setPageLoading] = useState(true)
  const [pageUnavailable, setPageUnavailable] = useState(false)
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contactMessage, setContactMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const fallbackCopy = getPublicValidationCopy('en')
  const copy = page ? getPublicValidationCopy(page.language) : fallbackCopy

  useEffect(() => {
    let active = true
    if (!publicId) {
      setPageUnavailable(true)
      setPageLoading(false)
      return
    }
    setPageLoading(true)
    setPageUnavailable(false)
    void apiClient
      .get<PublicValidationPageData>(
        `/public/validations/${encodeURIComponent(publicId)}`,
      )
      .then((response) => {
        if (active) setPage(response.data)
      })
      .catch(() => {
        if (active) setPageUnavailable(true)
      })
      .finally(() => {
        if (active) setPageLoading(false)
      })
    return () => {
      active = false
    }
  }, [publicId])

  useEffect(() => {
    if (!page || viewSent.current) return
    const storageKey = `veyaship.validation.viewed.${publicId}`
    try {
      if (sessionStorage.getItem(storageKey)) {
        viewSent.current = true
        return
      }
      sessionStorage.setItem(storageKey, '1')
    } catch {
      // 浏览器禁用会话存储时仍在当前页面记录一次浏览。
    }
    viewSent.current = true
    void apiClient
      .post(`/public/validations/${encodeURIComponent(publicId)}/events`, {
        event_type: 'page_view',
        idempotency_key: eventKey('view'),
        ...(clickId ? { click_id: clickId } : {}),
      })
      .catch(() => undefined)
  }, [clickId, page, publicId])

  const recordClick = () => {
    void apiClient
      .post(`/public/validations/${encodeURIComponent(publicId)}/events`, {
        event_type: 'cta_click',
        idempotency_key: eventKey('click'),
        ...(clickId ? { click_id: clickId } : {}),
      })
      .catch(() => undefined)
    document
      .getElementById('validation-lead-form')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const submitLead = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!contactEmail.trim() && !contactMessage.trim()) {
      setSubmitError(copy.requiredError)
      return
    }
    setSubmitting(true)
    setSubmitError('')
    try {
      await apiClient.post(
        `/public/validations/${encodeURIComponent(publicId)}/events`,
        {
          event_type: 'lead',
          idempotency_key: eventKey('lead'),
          contact_email: contactEmail.trim() || undefined,
          contact_name: contactName.trim() || undefined,
          contact_message: contactMessage.trim() || undefined,
          ...(clickId ? { click_id: clickId } : {}),
        },
      )
      setSubmitted(true)
    } catch {
      setSubmitError(copy.submitError)
    } finally {
      setSubmitting(false)
    }
  }

  if (pageLoading) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-[var(--factory-ground)] px-5">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {copy.loading}
        </div>
      </main>
    )
  }

  if (pageUnavailable || !page) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-[var(--factory-ground)] px-5">
        <section className="w-full max-w-md border border-border bg-[var(--factory-panel)] p-6 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-muted-foreground" />
          <h1 className="mt-4 text-xl font-semibold">
            {copy.unavailableTitle}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {copy.unavailableFallback}
          </p>
        </section>
      </main>
    )
  }

  const marketName = getMarketDisplayName(page.market, page.language)
  const priceText = formatPrice(
    page.price_amount,
    page.price_currency,
    page.language,
  )
  const privacyNote = page.privacy_note || copy.privacyFallback
  const display = resolveLandingDisplayCopy({
    language: page.language,
    market: page.market,
    productName: page.product_name,
    title: page.title,
    headline: page.headline,
    description: page.description,
  })
  const headlineUsesCjk = containsHanText(display.headline)

  return (
    <div className="min-h-[100dvh] bg-[var(--factory-ground)] text-foreground">
      <header className="border-b border-border bg-[var(--factory-side)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link to="/" className="flex items-center gap-2.5">
            <BrandMark className="h-8 w-8" />
            <span className="text-base font-semibold">VeyaShip</span>
          </Link>
          <span className="border border-border px-3 py-1 text-xs text-muted-foreground">
            {copy.badge}
          </span>
        </div>
      </header>

      <main
        lang={page.language}
        className="mx-auto grid max-w-6xl items-start gap-8 px-5 py-8 sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1.08fr)_minmax(380px,0.92fr)] lg:gap-12 lg:py-16"
      >
        <section className="min-w-0">
          {page.hero_image_url ? (
            <div className="overflow-hidden border border-border bg-[var(--factory-panel)]">
              <img
                src={page.hero_image_url}
                alt={display.productName}
                referrerPolicy="no-referrer"
                className="aspect-[16/11] w-full object-cover"
              />
              <div className="grid grid-cols-2 border-t border-border">
                <div className="border-r border-border px-4 py-3">
                  <p className="text-xs text-muted-foreground">
                    {copy.targetMarket}
                  </p>
                  <p className="mt-1 text-sm font-medium">{marketName}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-muted-foreground">
                    {copy.plannedPrice}
                  </p>
                  <p className="mt-1 font-mono text-sm font-medium">
                    {priceText}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="border border-border bg-[var(--factory-panel)] p-6 sm:p-8">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <BrandMark className="h-5 w-5" />
                <span>{copy.productSnapshot}</span>
              </div>
              <h2 className="mt-8 max-w-xl [overflow-wrap:anywhere] text-2xl font-semibold leading-snug sm:text-[30px] sm:leading-[1.3]">
                {display.productName}
              </h2>
              <div className="mt-8 grid grid-cols-2 border-t border-border pt-4">
                <div className="border-r border-border pr-4">
                  <p className="text-xs text-muted-foreground">
                    {copy.targetMarket}
                  </p>
                  <p className="mt-1 text-sm font-medium">{marketName}</p>
                </div>
                <div className="pl-4">
                  <p className="text-xs text-muted-foreground">
                    {copy.plannedPrice}
                  </p>
                  <p className="mt-1 font-mono text-sm font-medium">
                    {priceText}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="mt-7 sm:mt-8">
            <h1
              className={`max-w-2xl [overflow-wrap:anywhere] font-semibold ${
                headlineUsesCjk
                  ? 'text-[30px] leading-[1.38] sm:text-[34px] sm:leading-[1.36] lg:text-[38px] lg:leading-[1.34]'
                  : 'text-[30px] leading-[1.16] sm:text-[36px] sm:leading-[1.14] lg:text-[42px] lg:leading-[1.14]'
              }`}
            >
              {display.headline}
            </h1>
            <p className="mt-4 max-w-2xl text-[15px] leading-7 text-muted-foreground sm:text-base sm:leading-[1.8]">
              {display.description}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-4">
              <Button
                size="lg"
                className="h-12 gap-2 px-6 text-sm"
                onClick={recordClick}
              >
                {page.cta_label}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="mt-8 grid gap-4 border-y border-border py-5 sm:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-accent)]" />
              <span className="text-xs leading-5 text-muted-foreground">
                {copy.noPayment}
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-accent)]" />
              <span className="text-xs leading-5 text-muted-foreground">
                {copy.termsFirst}
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[var(--factory-accent)]" />
              <span className="text-xs leading-5 text-muted-foreground">
                {copy.directUpdates}
              </span>
            </div>
          </div>
        </section>

        <aside className="min-w-0 lg:sticky lg:top-6">
          <section
            id="validation-lead-form"
            className="scroll-mt-6 border border-border bg-[var(--factory-panel)] p-5 sm:p-6"
          >
            {submitted ? (
              <div className="py-2">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[color:rgba(157,187,173,0.35)] bg-[color:rgba(157,187,173,0.08)] text-[var(--factory-mint)]">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <h2 className="mt-5 text-2xl font-semibold">
                  {copy.successTitle}
                </h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  {copy.successBody}
                </p>
              </div>
            ) : (
              <>
                <h2 className="text-xl font-semibold">{copy.formTitle}</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {copy.formIntro}
                </p>
                <form className="mt-6 space-y-4" onSubmit={submitLead}>
                  <div className="space-y-2">
                    <Label htmlFor="public-contact-name">
                      {copy.nameLabel}
                    </Label>
                    <Input
                      id="public-contact-name"
                      value={contactName}
                      onChange={(event) => setContactName(event.target.value)}
                      placeholder={copy.namePlaceholder}
                      autoComplete="name"
                      className="h-12 rounded-md bg-background"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="public-contact-email">
                      {copy.emailLabel}
                    </Label>
                    <Input
                      id="public-contact-email"
                      type="email"
                      value={contactEmail}
                      onChange={(event) => setContactEmail(event.target.value)}
                      placeholder={copy.emailPlaceholder}
                      autoComplete="email"
                      className="h-12 rounded-md bg-background"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="public-contact-message">
                      {copy.messageLabel}
                    </Label>
                    <textarea
                      id="public-contact-message"
                      value={contactMessage}
                      onChange={(event) =>
                        setContactMessage(event.target.value)
                      }
                      rows={3}
                      placeholder={copy.messagePlaceholder}
                      className="min-h-28 w-full resize-y rounded-md border border-input bg-background px-3 py-3 text-sm leading-6 outline-none focus-visible:border-[var(--factory-accent)] focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  {submitError && (
                    <p className="text-xs leading-5 text-[var(--factory-coral)]">
                      {submitError}
                    </p>
                  )}
                  <Button
                    type="submit"
                    className="h-12 w-full gap-2"
                    disabled={submitting}
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowRight className="h-4 w-4" />
                    )}
                    {submitting ? copy.submitting : copy.submit}
                  </Button>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {privacyNote}
                  </p>
                </form>
              </>
            )}

            <div className="mt-6 border-t border-border pt-5">
              <h3 className="text-sm font-semibold">
                {copy.whatHappensNext}
              </h3>
              <ol className="mt-3 space-y-3">
                {copy.nextSteps.map((step, index) => (
                  <li
                    key={step}
                    className="grid grid-cols-[24px_minmax(0,1fr)] gap-2 text-xs leading-5"
                  >
                    <span className="font-mono text-[var(--factory-accent)]">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="text-muted-foreground">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </aside>
      </main>

      <footer className="border-t border-border bg-[var(--factory-side)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <BrandMark className="h-5 w-5" />
            <span>VeyaShip</span>
          </div>
          <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <Link to="/terms" className="hover:text-foreground">
              {copy.terms}
            </Link>
            <Link to="/privacy" className="hover:text-foreground">
              {copy.privacy}
            </Link>
            <Link to="/contact" className="hover:text-foreground">
              {copy.contact}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
