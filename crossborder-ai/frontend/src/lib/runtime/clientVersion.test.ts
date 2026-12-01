import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { currentModuleEntry, extractModuleEntry } from './clientVersion'

describe('client version refresh', () => {
  it('从生产 index.html 提取带哈希的模块入口', () => {
    const html =
      '<html><body><script type="module" src="/assets/index-new.js"></script></body></html>'

    expect(extractModuleEntry(html)).toBe('/assets/index-new.js')
  })

  it('读取当前页面已经运行的模块入口', () => {
    const fakeDocument = {
      querySelector: () => ({
        getAttribute: () => '/assets/index-old.js',
      }),
    } as unknown as Document

    expect(currentModuleEntry(fakeDocument)).toBe('/assets/index-old.js')
  })

  it('应用启动时安装客户端版本检测', () => {
    const main = fs.readFileSync(
      path.resolve(process.cwd(), 'src/main.tsx'),
      'utf8',
    )

    expect(main).toContain('installClientVersionRefresh()')
  })
})
