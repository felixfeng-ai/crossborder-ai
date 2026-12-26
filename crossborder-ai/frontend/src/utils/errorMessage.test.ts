import { describe, expect, it } from 'vitest'

import { toErrorMessage } from './errorMessage'

describe('toErrorMessage', () => {
  it('保留后端中文字符串 detail', () => {
    const error = { response: { data: { detail: '商品不存在' } } }
    expect(toErrorMessage(error)).toBe('商品不存在')
  })

  it('提取 detail 对象里的中文 message', () => {
    const error = {
      response: {
        data: {
          detail: { code: 'invalid_url', message: '仅支持 1688 商品链接' },
        },
      },
    }
    expect(toErrorMessage(error)).toBe('仅支持 1688 商品链接')
  })

  it('提取 FastAPI 422 数组里的中文提示', () => {
    const error = {
      response: {
        data: {
          detail: [
            { loc: ['body', 'url'], msg: '链接格式不正确' },
            { loc: ['body', 'price'], msg: '价格不能为负数' },
          ],
        },
      },
    }
    expect(toErrorMessage(error)).toBe('链接格式不正确')
  })

  it('网络错误转换为可行动的中文提示', () => {
    const error = { message: 'Network Error' }
    expect(toErrorMessage(error, '抓取失败，请稍后重试')).toBe(
      '网络连接失败，请检查网络后重试',
    )
  })

  it('请求超时转换为重试提示', () => {
    const error = {
      code: 'ECONNABORTED',
      message: 'timeout of 30000ms exceeded',
    }
    expect(toErrorMessage(error, '发布失败')).toBe('请求超时，请稍后重试')
  })

  it('服务端 500 不向卖家暴露英文技术信息', () => {
    const error = {
      message: 'Request failed with status code 500',
      response: { status: 500, data: {} },
    }
    expect(toErrorMessage(error, '发布失败')).toBe(
      '服务暂时不可用，请稍后重试',
    )
  })

  it('过滤含英文技术词的 detail', () => {
    const error = {
      response: {
        data: {
          detail: { message: 'Connection refused by upstream' },
        },
      },
    }
    expect(toErrorMessage(error, '服务暂不可用')).toBe('服务暂不可用')
  })
})
