"""用户、认证令牌与账户接口的数据结构。

VeyaShip - User Schemas."""

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class UserCreate(BaseModel):
    email: EmailStr
    username: Optional[str] = Field(None, min_length=2, max_length=100)
    password: str = Field(..., min_length=6, max_length=128)


class UserResponse(BaseModel):
    id: UUID
    email: str
    username: Optional[str] = None
    credits: int
    plan: str
    created_at: datetime
    avatar_url: Optional[str] = None
    is_verified: bool = False
    # 管理员标记：邮箱在 ADMIN_EMAILS 配置里，前端据此显示后台管理入口
    is_admin: bool = False

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    session_id: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=128)


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(..., min_length=20, max_length=512)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=6, max_length=128)
    new_password: str = Field(..., min_length=12, max_length=128)


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirmRequest(BaseModel):
    token: str = Field(..., min_length=20, max_length=512)
    new_password: str = Field(..., min_length=12, max_length=128)


class PasswordResetAcceptedResponse(BaseModel):
    message: str


class EmailVerificationRequiredResponse(BaseModel):
    message: str
    email: EmailStr
    verification_required: Literal[True] = True
    resend_after_seconds: int


class EmailVerificationRequest(BaseModel):
    email: EmailStr


class EmailVerificationAcceptedResponse(BaseModel):
    message: str


class EmailVerificationConfirmRequest(BaseModel):
    token: str = Field(..., min_length=20, max_length=512)


class EmailVerificationConfirmedResponse(BaseModel):
    message: str
    purpose: str
    email: str


class EmailStatusResponse(BaseModel):
    email: str
    is_verified: bool
    verification_source: str
    pending_email: Optional[str] = None
    pending_expires_at: Optional[datetime] = None


class EmailChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=6, max_length=128)
    new_email: EmailStr


class EmailChangeRequestedResponse(BaseModel):
    message: str
    pending_email: EmailStr


class EmailVerificationActionResponse(BaseModel):
    message: str
