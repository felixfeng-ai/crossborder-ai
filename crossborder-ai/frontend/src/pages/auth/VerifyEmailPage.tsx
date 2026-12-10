import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Loader2, MailCheck, ShieldAlert } from 'lucide-react'

import { authApi } from '@/api/auth'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toErrorMessage } from '@/utils/errorMessage'

function readVerificationToken() {
  if (typeof window === 'undefined') return ''
  const fragment = window.location.hash.replace(/^#/, '')
  return new URLSearchParams(fragment).get('token')?.trim() || ''
}

export default function VerifyEmailPage() {
  const [params] = useSearchParams()
  const token = readVerificationToken()
  const [email, setEmail] = useState(params.get('email')?.trim() || '')
  const [verifying, setVerifying] = useState(Boolean(token))
  const [verified, setVerified] = useState(false)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const attempted = useRef(false)

  useEffect(() => {
    if (!token || attempted.current) return
    attempted.current = true
    let active = true
    const verify = async () => {
      try {
        const result = await authApi.confirmEmailVerification(token)
        if (active) {
          setVerified(true)
          setMessage(result.message)
        }
      } catch (reason) {
        if (active) {
          setError(toErrorMessage(reason, '验证链接无效或已过期'))
        }
      } finally {
        if (active) setVerifying(false)
      }
    }
    void verify()
    return () => {
      active = false
    }
  }, [token])

  const resend = async (event: FormEvent) => {
    event.preventDefault()
    if (!email.trim() || !email.includes('@')) {
      setError('请输入有效邮箱')
      return
    }
    setSending(true)
    setError('')
    setMessage('')
    try {
      const result = await authApi.requestEmailVerification(email.trim())
      setMessage(result.message)
    } catch (reason) {
      setError(toErrorMessage(reason, '暂时无法发送，请稍后重试'))
    } finally {
      setSending(false)
    }
  }

  if (token) {
    return (
      <AuthLayout>
        {verifying ? (
          <>
            <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            <h1 className="mt-4 text-[26px] font-semibold">正在验证邮箱</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              正在确认一次性验证链接，请不要关闭页面。
            </p>
          </>
        ) : verified ? (
          <>
            <CheckCircle2 className="h-8 w-8 text-[var(--factory-success)]" />
            <h1 className="mt-4 text-[26px] font-semibold">邮箱验证成功</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {message}
            </p>
            <Button asChild className="mt-6 h-11 w-full">
              <Link to="/login">返回登录</Link>
            </Button>
          </>
        ) : (
          <>
            <ShieldAlert className="h-7 w-7 text-destructive" />
            <h1 className="mt-4 text-[26px] font-semibold">验证链接无效</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {error}
            </p>
            <Button asChild className="mt-6 h-11 w-full">
              <Link to="/verify-email">重新发送验证邮件</Link>
            </Button>
          </>
        )}
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <MailCheck className="h-8 w-8 text-[var(--factory-accent)]" />
      <h1 className="mt-4 text-[28px] font-semibold leading-tight">
        验证你的邮箱
      </h1>
      <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
        我们已发送一封一次性验证邮件。完成验证后，这个账号才可以登录 VeyaShip。
      </p>

      {message && (
        <div className="mt-6 border border-border bg-[var(--factory-panel)] p-4 text-xs leading-6 text-muted-foreground">
          {message}
        </div>
      )}

      <form onSubmit={resend} className="mt-7 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="verify-email">注册邮箱</Label>
          <Input
            id="verify-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
            className="h-11"
          />
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={sending} className="h-11 w-full">
          {sending ? '正在发送…' : '重新发送验证邮件'}
        </Button>
      </form>

      <p className="mt-5 text-[11px] leading-5 text-muted-foreground">
        没有收到？请检查垃圾邮件目录。验证链接只能在有效期内使用一次。
      </p>
      <p className="mt-4 text-xs text-muted-foreground">
        已完成验证？
        <Link to="/login" className="ml-1 font-medium text-foreground underline">
          返回登录
        </Link>
      </p>
    </AuthLayout>
  )
}
