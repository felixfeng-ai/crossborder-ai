import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('AI launcher final contract', () => {
  it('桌面使用安静的图标入口，移动端从工具菜单打开小 Veya', () => {
    const sidecar = readSource('src/components/agent/AgentSidecar.tsx')
    const header = readSource('src/components/layout/header.tsx')

    expect(sidecar).toContain('hidden h-14 w-14')
    expect(sidecar).toContain('lg:flex')
    expect(sidecar).toContain('rounded-[18px]')
    expect(sidecar).toContain('bg-[var(--factory-raised)]')
    expect(sidecar).not.toContain('问 AI')
    expect(sidecar).not.toContain('h-[72px] w-[72px]')
    expect(header).toContain('打开小 Veya')
  })

  it('小 Veya 使用方案 A 白瓷机器人实心矢量', () => {
    const mark = readSource('src/components/brand/AssistantMark.tsx')

    expect(mark).toContain('viewBox="0 0 256 256"')
    expect(mark).toContain('aria-label="VeyaShip 小 Veya"')
    expect(mark).toContain('fill="#F3F2ED"')
    expect(mark).toContain('fill="#151615"')
    expect(mark).toContain('fill="#D8B56D"')
    expect(mark).not.toContain('<rect')
    expect(mark).not.toContain('stroke=')
  })
})
