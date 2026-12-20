import { describe, expect, it } from 'vitest'
import {
  buildDefaultLandingPagePayload,
  buildValidationWorkflowSteps,
  defaultManualEventType,
  nextValidationWorkflowAction,
  resolveLandingDisplayCopy,
  validationConfigLocked,
  validationDecisionLabel,
  validationEventLabel,
} from './validationWorkspace'

describe('出海验证工作台规则', () => {
  it('根据证据目标选择人工补录类型', () => {
    expect(defaultManualEventType('purchase')).toBe('purchase')
    expect(defaultManualEventType('consultation')).toBe(
      'consultation_request',
    )
    expect(defaultManualEventType('missing')).toBe('lead')
  })

  it('英语实验生成面向访客的文案和真实主图字段', () => {
    const payload = buildDefaultLandingPagePayload({
      product_name: '便携式咖啡萃取器',
      market: 'US',
      language: 'en',
      target_customer: '通勤上班族',
      hypothesis: '用户愿意支付 129 美元',
      evidence_target: 'refundable_reservation',
      product_image_url: 'https://cdn.example.com/coffee.webp',
      plan: { primary_action: '可退款预订' },
    })

    expect(payload.headline).toMatch(/early access/i)
    expect(payload.headline).not.toMatch(/[\u3400-\u9fff]/)
    expect(payload.description).not.toContain('当前目标')
    expect(payload.description).not.toMatch(/[\u3400-\u9fff]/)
    expect(payload.cta_label).toMatch(/apply/i)
    expect(payload.cta_label).not.toBe('可退款预订')
    expect(payload.title).toBe('便携式咖啡萃取器')
    expect(payload.cta_type).toBe('refundable_reservation')
    expect(payload.hero_image_url).toBe(
      'https://cdn.example.com/coffee.webp',
    )
  })

  it('目标语言能容纳商品名时仍使用真实商品名', () => {
    const payload = buildDefaultLandingPagePayload({
      product_name: 'Portable Coffee Maker',
      market: 'US',
      language: 'en',
      target_customer: 'Commuters',
      hypothesis: 'They will pay for better coffee.',
      evidence_target: 'lead',
      plan: { primary_action: 'Request early access' },
    })

    expect(payload.headline).toContain('Portable Coffee Maker')
    expect(payload.description).toContain('Portable Coffee Maker')
  })

  it('旧版中英混排自动文案在展示层切换为完整目标语言', () => {
    const display = resolveLandingDisplayCopy({
      language: 'en',
      market: 'US',
      productName: '圣诞杯子定制伴手礼套装',
      title: '圣诞杯子定制伴手礼套装',
      headline: 'Get early access to 圣诞杯子定制伴手礼套装',
      description:
        '圣诞杯子定制伴手礼套装 is being prepared for an early release in the United States market.',
    })

    expect(display.localized).toBe(true)
    expect(display.title).toBe('New product')
    expect(display.productName).toBe('New product')
    expect(display.headline).toBe('Get early access to this new product')
    expect(display.description).toMatch(/This new product is being prepared/)
    expect(display.headline).not.toMatch(/[\u3400-\u9fff]/)
    expect(display.description).not.toMatch(/[\u3400-\u9fff]/)
  })

  it('人工填写的纯英文旧文案不会被兼容逻辑覆盖', () => {
    const display = resolveLandingDisplayCopy({
      language: 'en',
      market: 'US',
      productName: '圣诞杯子定制伴手礼套装',
      title: 'Holiday Gift Set',
      headline: 'A calmer holiday gift set for coffee lovers',
      description:
        'A complete gift box designed for customers who want a practical seasonal present.',
    })

    expect(display.localized).toBe(true)
    expect(display.title).toBe('Holiday Gift Set')
    expect(display.headline).toBe(
      'A calmer holiday gift set for coffee lovers',
    )
    expect(display.description).toContain('A complete gift box')
  })

  it('事件和决策都有可读中文标签', () => {
    expect(validationEventLabel('page_view')).toContain('页面浏览')
    expect(validationEventLabel('purchase')).toContain('真实购买')
    expect(validationDecisionLabel('continue')).toBe('建议继续')
    expect(validationDecisionLabel('unknown')).toBe('待确认')
  })

  it('验证工作流按五步返回投放准备和下一步动作', () => {
    const steps = buildValidationWorkflowSteps({
      experiment_id: 'experiment-1',
      product_name: '便携式咖啡萃取器',
      status: 'planned',
      landing_page: { status: 'published' },
      campaign_id: null,
      evidence_summary: {
        target_met: false,
        total_events: 0,
        required_count: 1,
      },
      latest_decision: null,
    })

    expect(steps.map((step) => step.label)).toEqual([
      '定义实验',
      '素材与验证页',
      '投放准备',
      '证据回收',
      '决策结论',
    ])
    expect(steps[2]).toMatchObject({
      id: 'validation-delivery',
      state: 'current',
    })
    expect(
      nextValidationWorkflowAction({
        experiment_id: 'experiment-1',
        product_name: '便携式咖啡萃取器',
        status: 'planned',
        landing_page: { status: 'published' },
        campaign_id: null,
        evidence_summary: {
          target_met: false,
          total_events: 0,
          required_count: 1,
        },
        latest_decision: null,
      }),
    ).toEqual({
      label: '准备营销活动',
      target: 'validation-delivery',
    })
  })

  it('只有计划态实验允许修改目标证据和预算', () => {
    expect(validationConfigLocked('planned')).toBe(false)
    expect(validationConfigLocked('running')).toBe(true)
    expect(validationConfigLocked('completed')).toBe(true)
  })
})
