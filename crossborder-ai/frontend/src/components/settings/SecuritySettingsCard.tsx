import { useState, type FormEvent } from 'react'
import { KeyRound, ShieldCheck } from 'lucide-react'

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
import { validateNewPassword } from '@/lib/auth/passwordPolicy'
import { useAuthStore } from '@/stores/authStore'

export function SecuritySettingsCard() {
  const changePassword = useAuthStore((state) => state.changePassword)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!currentPassword) {
      setError('请输入当前密码')
      return
    }
    const validation = validateNewPassword(
      newPassword,
      confirmation,
      currentPassword,
    )
    if (validation) {
      setError(validation)
      return
    }
    setSubmitting(true)
    setError('')
    setSuccess('')
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmation('')
      setSuccess('密码已更新，其他设备已经退出登录')
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : '密码修改失败，请稍后重试',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4" />
          账号安全
        </CardTitle>
        <CardDescription>
          修改密码后，其他设备会立即退出。当前设备会获得新的登录会话。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="current-password">当前密码</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="settings-new-password">新密码</Label>
              <Input
                id="settings-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-confirm-password">确认新密码</Label>
              <Input
                id="settings-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </div>
          </div>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          {success && (
            <p className="text-xs text-[var(--factory-success)]">{success}</p>
          )}
          <Button type="submit" disabled={submitting}>
            <KeyRound className="mr-2 h-4 w-4" />
            {submitting ? '正在修改…' : '修改密码'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
