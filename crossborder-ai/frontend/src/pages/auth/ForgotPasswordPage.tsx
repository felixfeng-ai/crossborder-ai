import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Mail } from 'lucide-react'

import { authApi } from '@/api/auth'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toErrorMessage } from '@/utils/errorMessage'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!email.trim() || !email.includes('@')) {
      setError('请输入有效邮箱')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const result = await authApi.requestPasswordReset(email.trim())
      setMessage(result.message)
    } catch (reason) {
      setError(toErrorMessage(reason, '暂时无法提交，请稍后重试'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <Link
        to="/login"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        返回登录
      </Link>
      <h1 className="mt-5 text-[28px] font-semibold leading-tight">
        找回密码
      </h1>
      <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
        输入注册邮箱，我们会发送一封 30 分钟内有效的重置邮件。
      </p>

      {message ? (
        <div className="mt-8 border border-border bg-[var(--factory-panel)] p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Mail className="h-4 w-4" />
            请求已受理
          </div>
          <p className="mt-2 text-xs leading-6 text-muted-foreground">
            {message}
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reset-email">邮箱</Label>
            <Input
              id="reset-email"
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
          <Button
            type="submit"
            disabled={submitting}
            className="h-11 w-full"
          >
            {submitting ? '正在提交…' : '发送重置邮件'}
          </Button>
        </form>
      )}

      <p className="mt-6 text-[11px] leading-5 text-muted-foreground">
        为避免泄露账号状态，无论邮箱是否注册，页面都会返回相同提示。
      </p>
    </AuthLayout>
  )
}
