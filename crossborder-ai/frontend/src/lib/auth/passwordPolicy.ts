export const PASSWORD_MIN_LENGTH = 12

export function validateNewPassword(
  password: string,
  confirmation?: string,
  currentPassword?: string,
): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `密码至少需要 ${PASSWORD_MIN_LENGTH} 位`
  }
  if (password !== password.trim()) {
    return '密码首尾不能包含空格'
  }
  if (currentPassword && password === currentPassword) {
    return '新密码不能与当前密码相同'
  }
  if (confirmation !== undefined && password !== confirmation) {
    return '两次输入的密码不一致'
  }
  return null
}
