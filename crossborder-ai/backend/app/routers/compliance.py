"""统一合规报告、人工复核和到期复检 API。"""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.user import User
from app.services.compliance_service import (
    ComplianceReviewConflict,
    ComplianceTargetNotFound,
    build_compliance_overview,
    build_compliance_report,
    get_workspace_report,
    list_compliance_candidates,
    list_workspace_reports,
    manual_input_from_report,
    review_compliance_report,
    serialize_workspace_report,
)


router = APIRouter(prefix="/compliance", tags=["Compliance"])


class CreateComplianceReportRequest(BaseModel):
    """统一合规检查目标。"""

    subject_type: Literal["listing", "marketing_copy", "manual_text"]
    subject_id: UUID | None = None
    content: str | None = Field(default=None, max_length=20000)
    platform: str | None = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def validate_target(self):
        """直接输入必须有正文；已有对象仍必须提供主体标识。"""

        if self.subject_type == "manual_text":
            normalized = (self.content or "").strip()
            if not normalized:
                raise ValueError("请输入要检查的内容")
            self.content = normalized
            self.platform = (self.platform or "general").strip().lower()
        elif self.subject_id is None:
            raise ValueError("请选择要检查的对象")
        return self


class ReviewComplianceReportRequest(BaseModel):
    """人工复核决定与说明。"""

    decision: Literal["approve", "request_changes"]
    note: str = Field(min_length=4, max_length=2000)


def _ensure_writer(context: WorkspaceContext) -> None:
    """只有负责人、管理员或运营可以发起检查与复核。"""

    if context.role not in {"owner", "admin", "operator"}:
        raise HTTPException(status_code=403, detail="没有合规操作权限")


@router.get("/overview")
async def compliance_overview(
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """返回当前工作区合规概况。"""

    return await build_compliance_overview(db, context=context)


@router.get("/reports")
async def list_compliance_reports(
    include_history: bool = False,
    status: str | None = None,
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """列出当前报告；显式传入 include_history 时保留旧快照。"""

    items = await list_workspace_reports(
        db,
        context=context,
        include_history=include_history,
        status=status,
    )
    return {"total": len(items), "items": items}


@router.get("/candidates")
async def compliance_candidates(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """返回工作台可发起检查的 Listing 与营销文案。"""

    return await list_compliance_candidates(
        db,
        context=context,
        current_user=current_user,
    )


@router.get("/reports/{report_id}")
async def get_compliance_report(
    report_id: UUID,
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """返回报告详情、发现项和最近人工复核记录。"""

    report = await get_workspace_report(
        db,
        report_id=report_id,
        context=context,
    )
    if report is None:
        raise HTTPException(status_code=404, detail="合规报告不存在")
    return await serialize_workspace_report(db, report)


@router.post("/reports")
async def create_compliance_report(
    payload: CreateComplianceReportRequest,
    response: Response,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """创建统一合规报告；输入未变化时复用当前快照。"""

    _ensure_writer(context)
    try:
        result = await build_compliance_report(
            db,
            subject_type=payload.subject_type,
            subject_id=payload.subject_id,
            content=payload.content,
            platform=payload.platform,
            context=context,
            current_user=current_user,
        )
    except ComplianceTargetNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    response.status_code = 200 if result["reused"] else 201
    return {**result["report"], "reused": result["reused"]}


@router.post("/reports/{report_id}/recheck")
async def recheck_compliance_report(
    report_id: UUID,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """按来源对象重新检查并返回最新当前报告。"""

    _ensure_writer(context)
    report = await get_workspace_report(
        db,
        report_id=report_id,
        context=context,
    )
    if report is None:
        raise HTTPException(status_code=404, detail="合规报告不存在")
    try:
        content = None
        platform = None
        if report.subject_type == "manual_text":
            content, platform = manual_input_from_report(report)
        result = await build_compliance_report(
            db,
            subject_type=report.subject_type,
            subject_id=report.subject_id,
            content=content,
            platform=platform,
            context=context,
            current_user=current_user,
        )
    except ComplianceTargetNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {**result["report"], "reused": result["reused"]}


@router.post("/reports/{report_id}/review")
async def review_report(
    report_id: UUID,
    payload: ReviewComplianceReportRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """确认待复核报告或要求整改，硬阻断不能人工放行。"""

    _ensure_writer(context)
    try:
        return await review_compliance_report(
            db,
            report_id=report_id,
            context=context,
            current_user=current_user,
            decision=payload.decision,
            note=payload.note,
        )
    except ComplianceTargetNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ComplianceReviewConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
