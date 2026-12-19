export interface BrandToneOption {
  value: string
  label: string
  description: string
}

/** 后端继续使用稳定协议值，界面只展示卖家能直接理解的中文语气。 */
export const BRAND_TONE_OPTIONS: BrandToneOption[] = [
  {
    value: 'professional',
    label: '专业可信',
    description: '表达准确、克制，适合 B2B 与功能型商品。',
  },
  {
    value: 'casual',
    label: '亲切自然',
    description: '像日常对话，适合社交平台与生活方式商品。',
  },
  {
    value: 'luxury',
    label: '高端克制',
    description: '少用夸张形容词，突出材质、设计与品质。',
  },
  {
    value: 'friendly',
    label: '友好耐心',
    description: '语气温暖，适合客服说明与首次购买引导。',
  },
  {
    value: 'persuasive',
    label: '有说服力',
    description: '突出利益点与行动理由，适合转化型文案。',
  },
  {
    value: 'humorous',
    label: '轻松幽默',
    description: '适度俏皮，适合低决策门槛的大众商品。',
  },
  {
    value: 'custom',
    label: '自定义语气',
    description: '用自己的描述定义品牌说话方式。',
  },
]

export function brandToneLabel(value: string): string {
  return (
    BRAND_TONE_OPTIONS.find((option) => option.value === value)?.label ||
    '专业可信'
  )
}
