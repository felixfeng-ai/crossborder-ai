import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  getTimeZoneDisplay,
  getTimeZoneGroups,
  isValidTimeZone,
  timeZoneOffsetLabel,
} from './timezones'

describe('通知时区选项', () => {
  it('提供常用出海时区且选项不重复', () => {
    const groups = getTimeZoneGroups('Asia/Shanghai')
    const values = groups.flatMap((group) =>
      group.options.map((option) => option.value),
    )

    expect(values).toContain('Asia/Shanghai')
    expect(values).toContain('America/New_York')
    expect(values).toContain('Europe/London')
    expect(values).toContain('Australia/Sydney')
    expect(values).toContain('Etc/UTC')
    expect(new Set(values).size).toBe(values.length)
    expect(values.every(isValidTimeZone)).toBe(true)
  })

  it('保留不在常用列表中的历史时区', () => {
    const groups = getTimeZoneGroups('Europe/Kyiv')
    const first = groups[0]

    expect(first.label).toBe('当前设置')
    expect(first.options[0].value).toBe('Europe/Kyiv')
  })

  it('为当前时区生成可读名称和 UTC 偏移', () => {
    expect(
      timeZoneOffsetLabel('Asia/Shanghai', new Date('2026-01-15T00:00:00Z')),
    ).toBe('UTC+8')
    const display = getTimeZoneDisplay('America/New_York')
    expect(display.label).not.toBe('')
    expect(display.offset).toMatch(/^UTC[+-]\d+/)
  })

  it('Web 通知页使用下拉菜单而不是时区文本输入', () => {
    const source = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/pages/notifications/NotificationSettingsPage.tsx',
      ),
      'utf8',
    )

    expect(source).toContain('<select')
    expect(source).toContain('aria-label="通知时区"')
    expect(source).not.toContain('使用 IANA 时区名称')
    expect(source).not.toMatch(
      /<input[\s\S]{0,260}value=\{draft\.timezone\}/,
    )
  })

  it('App 通知页使用时区底部选择面板而不是手动输入', () => {
    const source = fs.readFileSync(
      path.resolve(
        process.cwd(),
        '../mobile/src/app/notification-settings.tsx',
      ),
      'utf8',
    )

    expect(source).toContain('timeZonePickerOpen')
    expect(source).toContain('accessibilityLabel="选择通知时区"')
    expect(source).toContain('选择时区')
    expect(source).toContain('useSafeAreaInsets')
    expect(source).toContain('Math.max(insets.bottom, 16)')
    expect(source).not.toContain('accessibilityLabel="通知时区"')
    expect(source).not.toMatch(
      /<TextInput[\s\S]{0,500}draft\.timezone/,
    )
  })
})
