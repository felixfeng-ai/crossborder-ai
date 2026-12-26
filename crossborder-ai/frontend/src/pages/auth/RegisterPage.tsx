import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import LegalConsent from '@/components/legal/LegalConsent'
import { useAuthStore } from '@/stores/authStore'

const registerSchema = z
  .object({
    email: z.string().email('邮箱格式不正确'),
    username: z.string().min(3, '用户名至少 3 个字符').max(100),
    password: z.string().min(6, '密码至少 6 个字符'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: '两次密码不一致',
    path: ['confirmPassword'],
  })

type RegisterForm = z.infer<typeof registerSchema>

export default function RegisterPage() {
  const navigate = useNavigate()
  const { register: registerUser, isLoading, error, clearError } = useAuthStore()
  const [step, setStep] = useState(1)
  const [showPassword, setShowPassword] = useState(false)

  // 从登录页切到注册页时清理旧错误，两个表单不共享失败提示。
  useEffect(() => {
    clearError()
  }, [clearError])

  const {
    register,
    handleSubmit,
    formState: { errors },
    trigger,
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      email: '',
      username: '',
      password: '',
      confirmPassword: '',
    },
  })

  const onSubmit = async (data: RegisterForm) => {
    clearError()
    try {
      await registerUser({
        email: data.email,
        username: data.username,
        password: data.password,
      })
      navigate('/app/today')
    } catch {
      // 错误由 authStore 统一转换为用户可读中文。
    }
  }

  const nextStep = async () => {
    const ok = await trigger(['email', 'username'])
    if (ok) setStep(2)
  }

  const inputClassName =
    'h-11 rounded-md border-[var(--factory-line-strong)] bg-[var(--factory-panel)]'

  return (
    <AuthLayout>
      <div>
        <h1 className="text-[28px] font-semibold leading-tight sm:text-[30px]">
          创建 VeyaShip 账号
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          创建你的工作区，开始管理跨境运营。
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

        {step === 1 ? (
          <>
            <div className="space-y-2">
              <Label htmlFor="register-email" className="text-xs font-medium">
                邮箱
              </Label>
              <Input
                id="register-email"
                type="email"
                inputMode="email"
                autoCapitalize="none"
                autoComplete="email"
                placeholder="you@company.com"
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={
                  errors.email ? 'register-email-error' : undefined
                }
                className={inputClassName}
                {...register('email')}
              />
              {errors.email && (
                <p
                  id="register-email-error"
                  className="text-xs text-[var(--factory-coral)]"
                >
                  {errors.email.message}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="register-username" className="text-xs font-medium">
                用户名
              </Label>
              <Input
                id="register-username"
                autoComplete="username"
                placeholder="your-name"
                aria-invalid={errors.username ? true : undefined}
                aria-describedby={
                  errors.username ? 'register-username-error' : undefined
                }
                className={inputClassName}
                {...register('username')}
              />
              {errors.username && (
                <p
                  id="register-username-error"
                  className="text-xs text-[var(--factory-coral)]"
                >
                  {errors.username.message}
                </p>
              )}
            </div>

            <Button
              type="button"
              onClick={nextStep}
              className="mt-1 h-11 w-full rounded-md text-sm font-semibold"
            >
              继续
            </Button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="-mt-2 flex h-11 w-fit items-center gap-1.5 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回账号信息
            </button>

            <div className="space-y-2">
              <Label htmlFor="register-password" className="text-xs font-medium">
                密码
              </Label>
              <div className="relative">
                <Input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="至少 6 位"
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={
                    errors.password ? 'register-password-error' : undefined
                  }
                  className={`${inputClassName} pr-12`}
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
                  id="register-password-error"
                  className="text-xs text-[var(--factory-coral)]"
                >
                  {errors.password.message}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="register-confirm-password" className="text-xs font-medium">
                确认密码
              </Label>
              <Input
                id="register-confirm-password"
                type="password"
                autoComplete="new-password"
                placeholder="再次输入密码"
                aria-invalid={errors.confirmPassword ? true : undefined}
                aria-describedby={
                  errors.confirmPassword
                    ? 'register-confirm-password-error'
                    : undefined
                }
                className={inputClassName}
                {...register('confirmPassword')}
              />
              {errors.confirmPassword && (
                <p
                  id="register-confirm-password-error"
                  className="text-xs text-[var(--factory-coral)]"
                >
                  {errors.confirmPassword.message}
                </p>
              )}
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="mt-1 h-11 w-full rounded-md text-sm font-semibold"
            >
              {isLoading ? '注册中…' : '创建账号'}
            </Button>
          </>
        )}
      </form>

      <LegalConsent mode="register" />

      <p className="mt-5 text-center text-xs text-muted-foreground">
        已有账号？
        <Link
          to="/login"
          className="ml-1 font-medium text-foreground hover:underline"
        >
          登录
        </Link>
      </p>
    </AuthLayout>
  )
}
