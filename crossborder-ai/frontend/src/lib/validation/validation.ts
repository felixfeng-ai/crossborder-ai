/** 出海机会验证的稳定展示与默认推荐规则。 */

export type ValidationProductType =
  | 'hardware'
  | 'physical_product'
  | 'beauty'
  | 'fashion'
  | 'software'
  | 'service'
  | 'other'

export type ValidationEvidenceTarget =
  | 'interest'
  | 'lead'
  | 'refundable_reservation'
  | 'sample_request'
  | 'trial_activation'
  | 'consultation'
  | 'preorder'
  | 'purchase'

const PRODUCT_TYPE_LABELS: Record<string, string> = {
  hardware: '高客单硬件',
  physical_product: '普通实体商品',
  beauty: '美妆个护',
  fashion: '服装配饰',
  software: '软件产品',
  service: 'B2B 服务',
  other: '其他产品',
}

const PRIMARY_ACTIONS: Record<string, string> = {
  hardware: '可退款预订',
  physical_product: '预购或购买',
  beauty: '样品申请或预购',
  fashion: '等待名单或预购',
  software: '试用激活或预约演示',
  service: '预约咨询或试点申请',
  other: '等待名单',
}

const EVIDENCE_LEVELS: Record<string, string> = {
  interest: 'E2 意向',
  lead: 'E2 意向',
  refundable_reservation: 'E3 承诺',
  sample_request: 'E3 承诺',
  trial_activation: 'E3 承诺',
  consultation: 'E3 承诺',
  preorder: 'E3 承诺',
  purchase: 'E4 付费',
}

const STATUS_LABELS: Record<string, string> = {
  planned: '待启动',
  running: '验证中',
  completed: '已验证',
  stopped: '已停止',
}

export function productTypeLabel(productType: string): string {
  return PRODUCT_TYPE_LABELS[productType] || '其他产品'
}

export function defaultPrimaryAction(productType: string): string {
  return PRIMARY_ACTIONS[productType] || '等待名单'
}

export function evidenceLevelLabel(evidenceTarget: string): string {
  return EVIDENCE_LEVELS[evidenceTarget] || '待确认'
}

export function validationStatusLabel(status: string): string {
  return STATUS_LABELS[status] || '状态待确认'
}

/** 商品类型切换时给出不冒进的默认证据门槛，用户仍可手动覆盖。 */
export function defaultEvidenceTarget(
  productType: ValidationProductType,
): ValidationEvidenceTarget {
  if (productType === 'hardware' || productType === 'fashion') {
    return 'refundable_reservation'
  }
  if (productType === 'physical_product') return 'preorder'
  if (productType === 'beauty') return 'sample_request'
  if (productType === 'software') return 'trial_activation'
  if (productType === 'service') return 'consultation'
  return 'lead'
}

