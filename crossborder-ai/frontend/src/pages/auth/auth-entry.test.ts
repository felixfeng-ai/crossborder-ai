import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('登录与注册页极简入口契约', () => {
  it('删除营销流程、编号和英文索引', () => {
    const layout = readSource('src/components/auth/AuthLayout.tsx')

    expect(layout).not.toContain('decisionStages')
    expect(layout).not.toContain('brandPillars')
    expect(layout).not.toContain('data-auth-agent-pipeline')
    expect(layout).not.toContain('AI Agent · 跨境决策与执行')
    expect(layout).not.toContain('从选品判断到真正上架')
    expect(layout).not.toContain('DECIDE → GENERATE → PUBLISH')
    expect(layout).not.toContain('AGENT / COMPLIANCE / ZERO CONFIG')
    expect(layout).not.toContain('今天的工作')
    expect(layout).not.toContain('离开电脑')
    expect(layout).not.toContain('小 Veya 会继续处理')
    expect(layout).not.toContain('任务保留')
    expect(layout).not.toContain('确认后执行')
    expect(layout).not.toContain('结果可追溯')
  })

  it('品牌区使用 Web 跨境运营工作台定位', () => {
    const layout = readSource('src/components/auth/AuthLayout.tsx')

    expect(layout).toContain('跨境运营')
    expect(layout).toContain('在一个工作台完成')
    expect(layout).toContain('商品与上架')
    expect(layout).toContain('素材与投放')
    expect(layout).toContain('数据与利润')
  })

  it('登录页让表单成为主角并保持生产级可达性', () => {
    const login = readSource('src/pages/auth/LoginPage.tsx')
    const register = readSource('src/pages/auth/RegisterPage.tsx')

    expect(login).toContain('登录 VeyaShip')
    expect(login).toContain('进入你的跨境运营工作台')
    expect(login).not.toContain('继续处理今天的出海工作')
    expect(login).not.toContain('返回首页')
    expect(login).toContain('aria-invalid')
    expect(login).toContain('aria-describedby')
    expect(login).toContain('h-11 w-11')
    expect(login).toContain('clearError()')
    expect(login).not.toContain('rounded-[5px]')
    expect(register).toContain('创建你的工作区，开始管理跨境运营')
    expect(register).not.toContain('今天的任务会继续保留')
    expect(register).toContain('h-11 w-11')
    expect(register).toContain('clearError()')
    expect(register).not.toContain('rounded-[5px]')
  })
})
