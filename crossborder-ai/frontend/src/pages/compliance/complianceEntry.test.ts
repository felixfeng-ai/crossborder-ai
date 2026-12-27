import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('统一合规工作台入口契约', () => {
  it('路由、导航和顶栏上下文共用同一入口', () => {
    expect(readSource('src/App.tsx')).toContain('path="compliance"')
    expect(readSource('src/lib/navigation.ts')).toContain(
      "path: '/app/compliance'",
    )
    expect(readSource('src/components/layout/sidebar.tsx')).toContain(
      "'/app/compliance': ShieldCheck",
    )
    expect(readSource('src/components/agent/AgentSidecar.tsx')).toContain(
      'compliancePage',
    )
  })

  it('工作台使用真实接口并保留移动触控热区', () => {
    const source = readSource(
      'src/pages/compliance/ComplianceWorkbenchPage.tsx',
    )
    expect(source).toContain("apiClient.get('/compliance/overview')")
    expect(source).toContain("apiClient.get('/compliance/candidates')")
    expect(source).toContain('/review')
    expect(source).toContain('/recheck')
    expect(source).toContain('manual_text')
    expect(source).toContain("searchParams.get('product_id')")
    expect(source).toContain("searchParams.get('listing')")
    expect(source).toContain('product_id')
    expect(source).toContain('直接输入')
    expect(source).toContain('待检查内容')
    expect(source).toContain('适用平台')
    expect(source).toContain('content: manualText.trim()')
    expect(source).toContain('min-h-11')
    expect(source).not.toContain('bg-gradient')
    expect(source).not.toContain('backdrop-blur')
  })
})
