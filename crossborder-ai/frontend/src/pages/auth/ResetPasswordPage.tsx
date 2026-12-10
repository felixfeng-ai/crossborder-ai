import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ShieldAlert } from 'lucide-react'

import { authApi } from '@/api/auth'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { validateNewPassword } from '@/lib/auth/passwordPolicy'
import { toErrorMessage } from '@/utils/errorMessage'

function readResetToken() {
  if (typeof window === 'undefined') return ''
  const fragment = window.location.hash.replace(/^#/, '')
  return new URLSearchParams(fragment).get('token')?.trim() || ''
}

export default function ResetPasswordPage() {
  const token = useMemo(readResetToken, [])
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [complete, setComplete] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const validation = validateNewPassword(password, confirmation)
    if (validation) {
      setError(validation)
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await authApi.confirmPasswordReset(token, password)
      setComplete(true)
    } catch (reason) {
      setError(toErrorMessage(reason, '链接无效或已过期'))
    } finally {
      setSubmitting(false)
    }
  }

  if (!token) {
    return (
      <AuthLayout>
        <ShieldAlert className="h-7 w-7 text-destructive" />
        <h1 className="mt-4 text-[26px] font-semibold">链接无效</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          当前链接缺少一次性令牌，请重新申请密码重置邮件。
        </p>
        <Button asChild className="mt-6 h-11 w-full">
          <Link to="/forgot-password">重新申请</Link>
        </Button>
      </AuthLayout>
    )
  }

  if (complete) {
    return (
      <AuthLayout>
        <CheckCircle2 className="h-8 w-8 text-[var(--factory-success)]" />
        <h1 className="mt-4 text-[26px] font-semibold">密码已更新</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          所有旧设备已经退出。请使用新密码重新登录。
        </p>
        <Button asChild className="mt-6 h-11 w-full">
          <Link to="/login">返回登录</Link>
        </Button>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <h1 className="text-[28px] font-semibold leading-tight">设置新密码</h1>
      <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
        新密码至少 12 位，设置成功后所有旧设备会退出登录。
      </p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="new-password">新密码</Label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-11"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm-password">再次输入</Label>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            className="h-11"
          />
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={submitting} className="h-11 w-full">
          {submitting ? '正在更新…' : '更新密码'}
        </Button>
      </form>
    </AuthLayout>
  )
}
