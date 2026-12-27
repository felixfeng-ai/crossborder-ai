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

  it('App 下载二维码指向 APK，Expo Web 作为次级手机网页入口', () => {
    const dialog = readSource('src/components/layout/DownloadAppDialog.tsx')

    expect(dialog).toContain('value={MOBILE_APP_DOWNLOAD_URL}')
    expect(dialog).toContain('href={MOBILE_APP_DOWNLOAD_URL}')
    expect(dialog).toContain('href={MOBILE_APP_WEB_URL}')
    expect(dialog).toContain('扫描下载 VeyaShip Android App')
  })

  it('登录、注册与法务不再残留旧品牌定位', () => {
    const login = readSource('src/pages/auth/LoginPage.tsx')
    const register = readSource('src/pages/auth/RegisterPage.tsx')
    const authLayout = readSource('src/components/auth/AuthLayout.tsx')
    const legal = readSource('src/lib/legal.ts')
    const mobileLegal = readSource(
      '../mobile/src/features/legal/legal-documents.json',
    )

    expect(login).toContain('<AuthLayout')
    expect(register).toContain('<AuthLayout')
    expect(authLayout).toContain('AI 出海工作台')
    expect(legal).toContain('AI 出海工作台')
    for (const source of [login, register, authLayout, legal, mobileLegal]) {
      expect(source).not.toContain('AI 跨境决策')
      expect(source).not.toContain('VeyaShip 跨境决策')
    }
  })
})
