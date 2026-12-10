import { useEffect, useState, type FormEvent } from 'react'
import { AtSign, MailCheck, ShieldAlert } from 'lucide-react'

import { authApi } from '@/api/auth'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toErrorMessage } from '@/utils/errorMessage'

const SOURCE_LABELS: Record<string, string> = {
  email_link: '邮件验证',
  legacy_backfill: '历史账号',
  registration_pending: '待验证',
}

export function EmailSettingsCard() {
  const [status, setStatus] = useState<Awaited<
    ReturnType<typeof authApi.getEmailStatus>
  > | null>(null)
  const [loading, setLoading] = useState(true)
  const [verifying, setVerifying] = useState(false)
  const [changing, setChanging] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const loadStatus = async () => {
    try {
      const result = await authApi.getEmailStatus()
      setStatus(result)
    } catch (reason) {
      setError(toErrorMessage(reason, '邮箱状态暂时无法读取'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadStatus()
  }, [])

  const verifyCurrentEmail = async () => {
    setVerifying(true)
    setMessage('')
    setError('')
    try {
      const result = await authApi.requestCurrentEmailVerification()
      setMessage(result.message)
    } catch (reason) {
      setError(toErrorMessage(reason, '验证邮件发送失败，请稍后重试'))
    } finally {
      setVerifying(false)
    }
  }

  const submitChange = async (event: FormEvent) => {
    event.preventDefault()
    if (!currentPassword) {
      setError('请输入当前密码')
      return
    }
    if (!newEmail.trim() || !newEmail.includes('@')) {
      setError('请输入有效的新邮箱')
      return
    }
    setChanging(true)
    setMessage('')
    setError('')
    try {
      const result = await authApi.requestEmailChange(
        currentPassword,
        newEmail.trim(),
      )
      setCurrentPassword('')
      setNewEmail('')
      setFormOpen(false)
      setMessage(result.message)
      await loadStatus()
    } catch (reason) {
      setError(toErrorMessage(reason, '换绑邮件发送失败，请稍后重试'))
    } finally {
      setChanging(false)
    }
  }

  const source = status?.verification_source || 'legacy_backfill'
  const canVerify = !status?.is_verified || source === 'legacy_backfill'

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <AtSign className="h-4 w-4" />
          邮箱与找回密码
        </CardTitle>
        <CardDescription>
          用于登录和找回密码。更换邮箱时，新邮箱验证完成前旧邮箱继续有效。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">当前邮箱</p>
            <p className="mt-1 break-all text-sm font-medium">
              {status?.email || '正在读取…'}
            </p>
          </div>
          {!loading && (
            <Badge variant={status?.is_verified ? 'secondary' : 'destructive'}>
              {SOURCE_LABELS[source] || source}
            </Badge>
          )}
        </div>

        {status?.pending_email && (
          <div className="border border-[var(--factory-line-strong)] bg-[var(--factory-panel)] p-3 text-xs leading-6">
            待确认新邮箱：
            <span className="ml-1 break-all font-medium">
              {status.pending_email}
            </span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {canVerify && (
            <Button
              type="button"
              variant="outline"
              disabled={verifying}
              onClick={() => void verifyCurrentEmail()}
            >
              <MailCheck className="mr-2 h-4 w-4" />
              {verifying ? '正在发送…' : '验证当前邮箱'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setFormOpen((open) => !open)
              setError('')
              setMessage('')
            }}
          >
            更换邮箱
          </Button>
        </div>

        {formOpen && (
          <form onSubmit={submitChange} className="space-y-3 border-t border-border pt-4">
            <div className="space-y-2">
              <Label htmlFor="email-change-password">当前密码</Label>
              <Input
                id="email-change-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email-change-new">新邮箱</Label>
              <Input
                id="email-change-new"
                type="email"
                autoComplete="email"
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                placeholder="new@company.com"
              />
            </div>
            <Button type="submit" disabled={changing}>
              {changing ? '正在发送…' : '发送换绑确认邮件'}
            </Button>
          </form>
        )}

        {message && (
          <p className="text-xs leading-5 text-[var(--factory-success)]">
            {message}
          </p>
        )}
        {error && (
          <p className="flex items-start gap-2 text-xs leading-5 text-destructive">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
