import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('release notes page', () => {
  it('展示正式版本详情并提供返回通知入口', () => {
    const source = readSource('src/pages/releases/ReleaseNotesPage.tsx')

    expect(source).toContain('本次更新')
    expect(source).toContain('返回通知')
    expect(source).toContain('/releases/${encodeURIComponent(version)}')
    expect(source).toContain('sections')
    expect(source).not.toContain('技术变化')
  })

  it('版本详情路由位于受保护 App 内', () => {
    const app = readSource('src/App.tsx')

    expect(app).toContain("() => import('@/pages/releases/ReleaseNotesPage')")
    expect(app).toContain(
      '<Route path="releases/:version" element={<ReleaseNotesPage />} />',
    )
  })
})
