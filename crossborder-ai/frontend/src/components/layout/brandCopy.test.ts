import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('VeyaShip brand copy', () => {
  it('品牌入口统一使用 AI 出海工作台', () => {
    expect(readSource('src/components/layout/sidebar.tsx')).toContain(
      'AI 出海工作台',
    )
    expect(readSource('index.html')).toContain('AI 出海工作台')
  })

  it('App 登录和下载提示统一使用出海工作', () => {
    expect(readSource('../mobile/src/app/sign-in.tsx')).toContain(
      '一天的出海工作',
    )
    expect(
      readSource('src/components/layout/DownloadAppDialog.tsx'),
    ).toContain('一天的出海工作')
  })
})
