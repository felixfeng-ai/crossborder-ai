/** 公开验证页的目标语言文案与地区展示。 */

export type ValidationLocale = 'zh' | 'en' | 'de' | 'ja' | 'fr' | 'es'

export interface PublicValidationCopy {
  badge: string
  loading: string
  unavailableTitle: string
  unavailableFallback: string
  noPayment: string
  termsFirst: string
  directUpdates: string
  productSnapshot: string
  targetMarket: string
  plannedPrice: string
  whatHappensNext: string
  nextSteps: [string, string, string]
  formTitle: string
  formIntro: string
  nameLabel: string
  namePlaceholder: string
  emailLabel: string
  emailPlaceholder: string
  messageLabel: string
  messagePlaceholder: string
  submit: string
  submitting: string
  requiredError: string
  submitError: string
  successTitle: string
  successBody: string
  privacyFallback: string
  terms: string
  privacy: string
  contact: string
  ctaNote: string
  ctaEarlyAccess: string
  ctaInterest: string
  ctaReservation: string
  ctaSample: string
  ctaTrial: string
  ctaConsultation: string
  ctaPreorder: string
  ctaPurchase: string
}

const INTL_LOCALES: Record<ValidationLocale, string> = {
  zh: 'zh-CN',
  en: 'en-US',
  de: 'de-DE',
  ja: 'ja-JP',
  fr: 'fr-FR',
  es: 'es-ES',
}

export const PUBLIC_VALIDATION_COPY: Record<
  ValidationLocale,
  PublicValidationCopy
> = {
  zh: {
    badge: '抢先体验',
    loading: '正在打开产品介绍',
    unavailableTitle: '这个页面暂时不可访问',
    unavailableFallback: '它可能尚未发布或已经下架。',
    noPayment: '当前不收款',
    termsFirst: '付款前先确认价格与条款',
    directUpdates: '只联系本次产品事宜',
    productSnapshot: '产品信息',
    targetMarket: '目标市场',
    plannedPrice: '计划价格',
    whatHappensNext: '接下来会发生什么',
    nextSteps: [
      '留下联系方式和你关心的问题。',
      '我们会确认价格、交付时间和相关条款。',
      '你确认无误后，再决定是否付款。',
    ],
    formTitle: '告诉我们你的需求',
    formIntro: '通常会在 2 个工作日内回复，不会向你收取任何费用。',
    nameLabel: '怎么称呼你',
    namePlaceholder: '可选',
    emailLabel: '邮箱',
    emailPlaceholder: 'name@company.com',
    messageLabel: '你最想了解什么',
    messagePlaceholder: '例如价格、交付时间或产品细节',
    submit: '提交申请',
    submitting: '正在提交',
    requiredError: '请留下邮箱或简短说明，方便我们联系你。',
    submitError: '提交失败，请稍后重试。',
    successTitle: '申请已收到',
    successBody: '我们会联系你确认产品细节和后续安排，目前没有产生任何付款。',
    privacyFallback: '联系方式仅用于本次产品联系。',
    terms: '服务条款',
    privacy: '隐私政策',
    contact: '联系我们',
    ctaNote: '付款前你可以先查看并确认全部条款。',
    ctaEarlyAccess: '申请抢先体验',
    ctaInterest: '了解产品详情',
    ctaReservation: '申请可退款预订资格',
    ctaSample: '申请样品',
    ctaTrial: '申请试用资格',
    ctaConsultation: '预约产品介绍',
    ctaPreorder: '加入预购名单',
    ctaPurchase: '登记购买意向',
  },
  en: {
    badge: 'Early access',
    loading: 'Loading product preview',
    unavailableTitle: 'This page is not available',
    unavailableFallback: 'It may be unpublished or no longer active.',
    noPayment: 'No payment collected today',
    termsFirst: 'Price and terms confirmed first',
    directUpdates: 'Only contacted about this product',
    productSnapshot: 'Product preview',
    targetMarket: 'Market',
    plannedPrice: 'Planned price',
    whatHappensNext: 'What happens next',
    nextSteps: [
      'Share your details and what you want to know.',
      'We confirm availability, price, timing, and terms.',
      'You decide whether to continue before paying.',
    ],
    formTitle: 'Tell us what you need',
    formIntro: 'We usually reply within 2 business days. No payment is collected here.',
    nameLabel: 'Name',
    namePlaceholder: 'Optional',
    emailLabel: 'Email',
    emailPlaceholder: 'name@company.com',
    messageLabel: 'What would you like to know?',
    messagePlaceholder: 'Pricing, timing, or product details',
    submit: 'Send request',
    submitting: 'Sending',
    requiredError: 'Add an email or a short note so we can follow up.',
    submitError: 'Could not send your request. Please try again.',
    successTitle: 'Request received',
    successBody: 'We will contact you to confirm product details and next steps. No payment has been collected.',
    privacyFallback: 'We only use your details to follow up about this product.',
    terms: 'Terms',
    privacy: 'Privacy',
    contact: 'Contact',
    ctaNote: 'You can review all terms before making any payment.',
    ctaEarlyAccess: 'Get early access',
    ctaInterest: 'Get product details',
    ctaReservation: 'Apply for priority reservation',
    ctaSample: 'Request a sample',
    ctaTrial: 'Apply for early access',
    ctaConsultation: 'Book an introduction',
    ctaPreorder: 'Join the pre-order list',
    ctaPurchase: 'Register your interest',
  },
  de: {
    badge: 'Früher Zugang',
    loading: 'Produktvorschau wird geladen',
    unavailableTitle: 'Diese Seite ist nicht verfügbar',
    unavailableFallback: 'Sie ist möglicherweise unveröffentlicht oder nicht mehr aktiv.',
    noPayment: 'Heute keine Zahlung',
    termsFirst: 'Preis und Bedingungen zuerst bestätigen',
    directUpdates: 'Kontakt nur zu diesem Produkt',
    productSnapshot: 'Produktvorschau',
    targetMarket: 'Markt',
    plannedPrice: 'Geplanter Preis',
    whatHappensNext: 'Wie es weitergeht',
    nextSteps: [
      'Hinterlassen Sie Ihre Daten und Ihre Fragen.',
      'Wir bestätigen Verfügbarkeit, Preis, Zeitplan und Bedingungen.',
      'Sie entscheiden vor jeder Zahlung.',
    ],
    formTitle: 'Was möchten Sie wissen?',
    formIntro: 'Wir antworten in der Regel innerhalb von 2 Werktagen. Hier wird nichts berechnet.',
    nameLabel: 'Name',
    namePlaceholder: 'Optional',
    emailLabel: 'E-Mail',
    emailPlaceholder: 'name@unternehmen.de',
    messageLabel: 'Ihre Frage',
    messagePlaceholder: 'Preis, Zeitplan oder Produktdetails',
    submit: 'Anfrage senden',
    submitting: 'Wird gesendet',
    requiredError: 'Bitte hinterlassen Sie eine E-Mail oder eine kurze Nachricht.',
    submitError: 'Die Anfrage konnte nicht gesendet werden. Bitte erneut versuchen.',
    successTitle: 'Anfrage erhalten',
    successBody: 'Wir melden uns mit Produktdetails und den nächsten Schritten. Es wurde nichts berechnet.',
    privacyFallback: 'Wir verwenden Ihre Daten nur für diese Produktanfrage.',
    terms: 'Bedingungen',
    privacy: 'Datenschutz',
    contact: 'Kontakt',
    ctaNote: 'Sie können alle Bedingungen vor einer Zahlung prüfen.',
    ctaEarlyAccess: 'Frühen Zugang anfragen',
    ctaInterest: 'Produktdetails erhalten',
    ctaReservation: 'Priorisierte Reservierung anfragen',
    ctaSample: 'Muster anfragen',
    ctaTrial: 'Frühen Zugang anfragen',
    ctaConsultation: 'Produktgespräch buchen',
    ctaPreorder: 'Vorbestellliste beitreten',
    ctaPurchase: 'Kaufinteresse registrieren',
  },
  ja: {
    badge: '先行案内',
    loading: '商品情報を読み込み中',
    unavailableTitle: 'このページは現在ご利用いただけません',
    unavailableFallback: '公開前、または終了した可能性があります。',
    noPayment: '現在の支払いは不要',
    termsFirst: '支払い前に価格と条件を確認',
    directUpdates: 'この商品に関する連絡のみ',
    productSnapshot: '商品情報',
    targetMarket: '対象市場',
    plannedPrice: '予定価格',
    whatHappensNext: '今後の流れ',
    nextSteps: [
      '連絡先と知りたい内容をお知らせください。',
      '在庫、価格、時期、条件を確認してご連絡します。',
      'ご納得いただいてから支払いをご判断ください。',
    ],
    formTitle: '知りたいことをお聞かせください',
    formIntro: '通常2営業日以内に返信します。このページでは料金は発生しません。',
    nameLabel: 'お名前',
    namePlaceholder: '任意',
    emailLabel: 'メールアドレス',
    emailPlaceholder: 'name@company.com',
    messageLabel: 'ご質問',
    messagePlaceholder: '価格、提供時期、商品の詳細など',
    submit: '申し込む',
    submitting: '送信中',
    requiredError: 'メールアドレスまたはご質問を入力してください。',
    submitError: '送信できませんでした。時間をおいて再度お試しください。',
    successTitle: 'お申し込みを受け付けました',
    successBody: '商品の詳細と次のご案内を連絡します。現時点で支払いは発生していません。',
    privacyFallback: 'ご連絡先は今回の商品案内にのみ使用します。',
    terms: '利用規約',
    privacy: 'プライバシー',
    contact: 'お問い合わせ',
    ctaNote: 'お支払い前にすべての条件をご確認いただけます。',
    ctaEarlyAccess: '先行案内を申し込む',
    ctaInterest: '商品詳細を確認する',
    ctaReservation: '優先予約を申し込む',
    ctaSample: 'サンプルを申し込む',
    ctaTrial: '先行利用を申し込む',
    ctaConsultation: '商品説明を予約する',
    ctaPreorder: '予約リストに参加する',
    ctaPurchase: '購入意向を登録する',
  },
  fr: {
    badge: 'Accès anticipé',
    loading: 'Chargement de l’aperçu produit',
    unavailableTitle: 'Cette page n’est pas disponible',
    unavailableFallback: 'Elle n’est peut-être pas publiée ou n’est plus active.',
    noPayment: 'Aucun paiement aujourd’hui',
    termsFirst: 'Prix et conditions confirmés avant paiement',
    directUpdates: 'Contact uniquement pour ce produit',
    productSnapshot: 'Aperçu produit',
    targetMarket: 'Marché',
    plannedPrice: 'Prix prévu',
    whatHappensNext: 'Et ensuite',
    nextSteps: [
      'Partagez vos coordonnées et vos questions.',
      'Nous confirmons disponibilité, prix, délai et conditions.',
      'Vous décidez avant tout paiement.',
    ],
    formTitle: 'Que souhaitez-vous savoir ?',
    formIntro: 'Nous répondons généralement sous 2 jours ouvrés. Aucun paiement ici.',
    nameLabel: 'Nom',
    namePlaceholder: 'Facultatif',
    emailLabel: 'E-mail',
    emailPlaceholder: 'name@entreprise.fr',
    messageLabel: 'Votre question',
    messagePlaceholder: 'Prix, délai ou détails du produit',
    submit: 'Envoyer la demande',
    submitting: 'Envoi en cours',
    requiredError: 'Ajoutez un e-mail ou un court message.',
    submitError: 'La demande n’a pas pu être envoyée. Veuillez réessayer.',
    successTitle: 'Demande reçue',
    successBody: 'Nous vous contacterons pour confirmer les détails et la suite. Aucun paiement n’a été prélevé.',
    privacyFallback: 'Vos coordonnées servent uniquement à ce suivi produit.',
    terms: 'Conditions',
    privacy: 'Confidentialité',
    contact: 'Contact',
    ctaNote: 'Vous pouvez consulter les conditions avant tout paiement.',
    ctaEarlyAccess: 'Demander un accès anticipé',
    ctaInterest: 'Recevoir les détails',
    ctaReservation: 'Demander une réservation prioritaire',
    ctaSample: 'Demander un échantillon',
    ctaTrial: 'Demander un accès anticipé',
    ctaConsultation: 'Planifier une présentation',
    ctaPreorder: 'Rejoindre la liste de précommande',
    ctaPurchase: 'Exprimer votre intérêt',
  },
  es: {
    badge: 'Acceso anticipado',
    loading: 'Cargando la vista del producto',
    unavailableTitle: 'Esta página no está disponible',
    unavailableFallback: 'Puede que no esté publicada o ya no esté activa.',
    noPayment: 'Sin pagos por ahora',
    termsFirst: 'Precio y condiciones antes de pagar',
    directUpdates: 'Solo te contactamos por este producto',
    productSnapshot: 'Vista del producto',
    targetMarket: 'Mercado',
    plannedPrice: 'Precio previsto',
    whatHappensNext: 'Qué pasa después',
    nextSteps: [
      'Déjanos tus datos y lo que quieres saber.',
      'Confirmamos disponibilidad, precio, plazo y condiciones.',
      'Tú decides antes de hacer cualquier pago.',
    ],
    formTitle: 'Cuéntanos qué necesitas',
    formIntro: 'Solemos responder en 2 días laborables. Aquí no se realiza ningún cobro.',
    nameLabel: 'Nombre',
    namePlaceholder: 'Opcional',
    emailLabel: 'Correo electrónico',
    emailPlaceholder: 'name@empresa.es',
    messageLabel: 'Tu consulta',
    messagePlaceholder: 'Precio, plazos o detalles del producto',
    submit: 'Enviar solicitud',
    submitting: 'Enviando',
    requiredError: 'Añade un correo o un mensaje breve.',
    submitError: 'No se pudo enviar la solicitud. Inténtalo de nuevo.',
    successTitle: 'Solicitud recibida',
    successBody: 'Te contactaremos para confirmar los detalles y los siguientes pasos. No se ha realizado ningún pago.',
    privacyFallback: 'Solo usamos tus datos para responder sobre este producto.',
    terms: 'Términos',
    privacy: 'Privacidad',
    contact: 'Contacto',
    ctaNote: 'Puedes revisar las condiciones antes de pagar.',
    ctaEarlyAccess: 'Solicitar acceso anticipado',
    ctaInterest: 'Recibir detalles del producto',
    ctaReservation: 'Solicitar reserva prioritaria',
    ctaSample: 'Solicitar una muestra',
    ctaTrial: 'Solicitar acceso anticipado',
    ctaConsultation: 'Reservar una presentación',
    ctaPreorder: 'Unirme a la lista de reserva',
    ctaPurchase: 'Registrar mi interés',
  },
}

export function resolveValidationLocale(language?: string): ValidationLocale {
  const normalized = (language || 'en').trim().toLowerCase()
  if (normalized.startsWith('zh')) return 'zh'
  if (normalized.startsWith('de')) return 'de'
  if (normalized.startsWith('ja')) return 'ja'
  if (normalized.startsWith('fr')) return 'fr'
  if (normalized.startsWith('es')) return 'es'
  return 'en'
}

export function publicValidationIntlLocale(language?: string): string {
  return INTL_LOCALES[resolveValidationLocale(language)]
}

export function getPublicValidationCopy(
  language?: string,
): PublicValidationCopy {
  return PUBLIC_VALIDATION_COPY[resolveValidationLocale(language)]
}

export function getMarketDisplayName(
  market: string,
  language?: string,
): string {
  try {
    const name = new Intl.DisplayNames(
      [publicValidationIntlLocale(language)],
      { type: 'region' },
    ).of(market.toUpperCase())
    return name || market.toUpperCase()
  } catch {
    return market.toUpperCase()
  }
}

export function getDefaultCtaLabel(
  language: string | undefined,
  evidenceTarget: string,
): string {
  const copy = getPublicValidationCopy(language)
  switch (evidenceTarget) {
    case 'refundable_reservation':
      return copy.ctaReservation
    case 'sample_request':
      return copy.ctaSample
    case 'trial_activation':
      return copy.ctaTrial
    case 'consultation':
      return copy.ctaConsultation
    case 'preorder':
      return copy.ctaPreorder
    case 'purchase':
      return copy.ctaPurchase
    case 'interest':
      return copy.ctaInterest
    default:
      return copy.ctaEarlyAccess
  }
}
