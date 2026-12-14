import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('Shopify attribution theme extension', () => {
  it('把点击标识写入购物车属性且不包含客户隐私', () => {
    const root = path.resolve(process.cwd(), '../extensions/veya-attribution')
    const script = fs.readFileSync(
      path.join(root, 'assets/veya-attribution.js'),
      'utf8',
    )
    const block = fs.readFileSync(
      path.join(root, 'blocks/veya-attribution.liquid'),
      'utf8',
    )

    expect(script).toContain('veya_click_id')
    expect(script).toContain('/cart/update.js')
    expect(script).toContain('attributes[veya_click_id]')
    expect(script).not.toContain('customer.email')
    expect(block).toContain('veya-attribution.js')
  })
})
