import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Eye, EyeOff } from 'lucide-react'

import { AuthLayout } from '@/components/auth/AuthLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import LegalConsent from '@/components/legal/LegalConsent'
import { useAuthStore } from '@/stores/authStore'

const loginSchema = z.object({
  email: z.string().email('邮箱格式不正确'),
  password: z.string().min(1, '请输入密码'),
})

type LoginForm = z.infer<typeof loginSchema>

export default function LoginPage() {
  const navigate = useNavigate()
  const { login, isLoading, error, clearError } = useAuthStore()
  const [showPassword, setShowPassword] = useState(false)

  // 跨页切换时清理上一个认证页留下的服务端错误，避免误导当前表单。
  useEffect(() => {
    clearError()
  }, [clearError])

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  const onSubmit = async (data: LoginForm) => {
    clearError()
    try {
      await login(data.email, data.password)
      navigate('/app/today')
    } catch {
      // 错误由 authStore 统一转换为用户可读中文。
    }
  }

  return (
    <AuthLayout>
      <div>
        <h1 className="text-[28px] font-semibold leading-tight sm:text-[30px]">
          登录 VeyaShip
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          进入你的跨境运营工作台。
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-4">
        {error && (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-md border border-[color:rgba(217,139,112,0.32)] bg-[color:rgba(217,139,112,0.1)] p-3 text-sm text-[var(--factory-coral)]"
          >
            {error}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="email" className="text-xs font-medium">
            邮箱
          </Label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoCapitalize="none"
            autoComplete="email"
            placeholder="you@company.com"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'login-email-error' : undefined}
            className="h-11 rounded-md border-[var(--factory-line-strong)] bg-[var(--factory-panel)]"
            {...register('email')}
          />
          {errors.email && (
            <p
              id="login-email-error"
              className="text-xs text-[var(--factory-coral)]"
            >
              {errors.email.message}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password" className="text-xs font-medium">
            密码
          </Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="输入密码"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={
                errors.password ? 'login-password-error' : undefined
              }
              className="h-11 rounded-md border-[var(--factory-line-strong)] bg-[var(--factory-panel)] pr-12"
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {errors.password && (
            <p
              id="login-password-error"
              className="text-xs text-[var(--factory-coral)]"
            >
              {errors.password.message}
            </p>
          )}
        </div>

        <Button
          type="submit"
          disabled={isLoading}
          className="mt-1 h-11 w-full rounded-md text-sm font-semibold"
        >
          {isLoading ? '登录中…' : '登录'}
        </Button>
      </form>

      <LegalConsent mode="login" />

      <p className="mt-5 text-center text-xs text-muted-foreground">
        还没有账号？
        <Link
          to="/register"
          className="ml-1 font-medium text-foreground hover:underline"
        >
          注册
        </Link>
      </p>
    </AuthLayout>
  )
}
