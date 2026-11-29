import { describe, expect, it } from 'vitest'
import {
  defaultPrimaryAction,
  evidenceLevelLabel,
  productTypeLabel,
  validationStatusLabel,
} from './validation'

describe('market validation helpers', () => {
  it('高客单硬件使用可退款预订作为默认行动', () => {
    expect(defaultPrimaryAction('hardware')).toBe('可退款预订')
  })

  it('软件与服务不会套用购买动作', () => {
    expect(defaultPrimaryAction('software')).toBe('试用激活或预约演示')
    expect(defaultPrimaryAction('service')).toBe('预约咨询或试点申请')
  })

  it('证据等级使用 E0 到 E4 的统一表达', () => {
    expect(evidenceLevelLabel('interest')).toBe('E2 意向')
    expect(evidenceLevelLabel('refundable_reservation')).toBe('E3 承诺')
    expect(evidenceLevelLabel('purchase')).toBe('E4 付费')
  })

  it('商品与实验状态有稳定的中文名称', () => {
    expect(productTypeLabel('hardware')).toBe('高客单硬件')
    expect(validationStatusLabel('planned')).toBe('待启动')
    expect(validationStatusLabel('running')).toBe('验证中')
  })
})

