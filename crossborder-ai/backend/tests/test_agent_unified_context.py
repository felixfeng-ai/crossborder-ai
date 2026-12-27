"""统一 Agent 工作模式与服务端上下文测试。"""

from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import StaticPool
from sqlalchemy import select

from app.core.database import Base
from app.models.agent_task import AgentTask
from app.models.compliance import ComplianceReport
from app.models.image_asset import ImageAsset
from app.models.listing_draft import ListingDraft
from app.models.product import Product
from app.models.user import User
from app.models.workspace import Workspace
from app.routers.agent import AgentPageContext, _normalize_workspace
from app.services.agent_context import build_system_prompt
from app.services.ai.agent_orchestrator import AgentOrchestrator
from app.services.agent_handoff_context import build_unified_agent_context
from app.services.workspaces import ensure_personal_workspace
from app.services import agent_task_executor


async def _user_workspace(db_session, email: str):
    user = User(
        email=email,
        username=email.split("@", 1)[0],
        password_hash="not-used",
    )
    db_session.add(user)
    await db_session.flush()
    workspace = await ensure_personal_workspace(db_session, user)
    return user, workspace


@pytest.mark.asyncio
async def test_unified_context_reads_owned_product_listing_report_asset_and_work_item(
    db_session,
):
    user, workspace = await _user_workspace(
        db_session,
        "unified-context@example.com",
    )
    product = Product(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        url="https://example.com/unified",
        title="统一上下文保温杯",
        main_image_url="/api/v1/images/assets/cover/file",
    )
    db_session.add(product)
    await db_session.flush()
    listing = ListingDraft(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        product_id=product.id,
        platform="amazon",
        language="en",
        tone="professional",
        status="ready",
        title="Unified Context Cup",
        description="Listing text",
        bullet_points="[]",
        content_hash="d" * 64,
        compliance_status="pass",
        compliance_violations="[]",
        version=3,
    )
    db_session.add(listing)
    await db_session.flush()
    report = ComplianceReport(
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        subject_type="listing",
        subject_id=listing.id,
        subject_version=3,
        product_id=product.id,
        title="合规报告",
        status="pass",
        risk_level="low",
        ruleset_version="test-1",
        policy_sources_json="[]",
        coverage_json="{}",
        evidence_json="{}",
        summary_json="{}",
        input_hash="e" * 64,
        finding_count=0,
        blocking_count=0,
        is_current=True,
    )
    asset = ImageAsset(
        user_id=user.id,
        workspace_id=workspace.id,
        name="保温杯主图",
        storage_key="unified-context-cover",
        content_type="image/jpeg",
        width=800,
        height=800,
        file_size=1000,
    )
    db_session.add_all([report, asset])
    await db_session.flush()
    from app.services.work_items import create_work_item

    work_item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=user.id,
        kind="product_launch",
        source="agent",
        title="完成统一上下文商品上架",
        source_type="product",
        source_id=str(product.id),
    )
    await db_session.commit()
    invalid_asset_id = str(uuid4())

    text = await build_unified_agent_context(
        db_session,
        workspace_id=workspace.id,
        user_id=user.id,
        page_context={
            "product_id": str(product.id),
            "listing_id": str(listing.id),
            "compliance_report_id": str(report.id),
            "work_item_id": str(work_item.id),
            "asset_ids": [str(asset.id), invalid_asset_id],
        },
    )

    assert "统一上下文保温杯" in text
    assert "Unified Context Cup" in text
    assert "合规报告" in text
    assert "保温杯主图" in text
    assert "完成统一上下文商品上架" in text
    assert invalid_asset_id not in text


@pytest.mark.asyncio
async def test_unified_context_hides_foreign_workspace_product(db_session):
    owner, owner_workspace = await _user_workspace(
        db_session,
        "unified-owner@example.com",
    )
    outsider, outsider_workspace = await _user_workspace(
        db_session,
        "unified-outsider@example.com",
    )
    product = Product(
        user_id=owner.id,
        workspace_id=owner_workspace.id,
        created_by_user_id=owner.id,
        url="https://example.com/private",
        title="其他工作区私有商品",
    )
    db_session.add(product)
    await db_session.commit()

    text = await build_unified_agent_context(
        db_session,
        workspace_id=outsider_workspace.id,
        user_id=outsider.id,
        page_context={"product_id": str(product.id)},
    )

    assert "其他工作区私有商品" not in text


def test_compliance_workspace_is_available_with_scoped_tools():
    assert _normalize_workspace("compliance") == "compliance"
    orchestrator = AgentOrchestrator(
        user=None,
        db=None,
        workspace="compliance",
    )
    tool_names = {
        item["function"]["name"]
        for item in orchestrator.tools_for_workspace("检查当前 Listing 合规")
    }
    assert "build_compliance_report" in tool_names
    assert "screen_ip_risk" in tool_names
    assert "search_platform_policies" in tool_names
    assert "compliance_fix" in tool_names
    assert "create_marketing_campaign_plan" not in tool_names
    assert "generate_product_video" not in tool_names
    assert "合规" in build_system_prompt("compliance")
    assert "法律结论" in build_system_prompt("compliance")


def test_agent_page_context_accepts_persistent_handoff_ids():
    context = AgentPageContext(
        route="/app/compliance-agent",
        page="合规 Agent",
        product_id="product-1",
        listing_id="listing-1",
        compliance_report_id="report-1",
        work_item_id="work-item-1",
        asset_ids=["asset-1", "asset-2"],
    )
    dumped = context.model_dump(exclude_defaults=True)
    assert dumped["work_item_id"] == "work-item-1"
    assert dumped["listing_id"] == "listing-1"
    assert dumped["asset_ids"] == ["asset-1", "asset-2"]


@pytest.mark.asyncio
async def test_executor_injects_unified_context_into_agent_instruction(monkeypatch):
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    factory = async_sessionmaker(
        engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(agent_task_executor, "async_session_factory", factory)

    captured = {}

    class FakeOrchestrator:
        def __init__(self, user, db, on_step=None, campaign_id=None):
            self.workspace = "compliance"

        async def run(self, instruction, history=None):
            captured["instruction"] = instruction
            return {"summary": "合规检查完成", "status": "success", "steps": []}

    monkeypatch.setattr(agent_task_executor, "AgentOrchestrator", FakeOrchestrator)

    async with factory() as db:
        user, workspace = await _user_workspace(db, "executor-context@example.com")
        product = Product(
            user_id=user.id,
            workspace_id=workspace.id,
            created_by_user_id=user.id,
            url="https://example.com/executor-context",
            title="执行器上下文商品",
        )
        db.add(product)
        await db.flush()
        listing = ListingDraft(
            user_id=user.id,
            workspace_id=workspace.id,
            created_by_user_id=user.id,
            product_id=product.id,
            platform="amazon",
            language="en",
            tone="professional",
            status="ready",
            title="Executor Context Listing",
            description="Context",
            bullet_points="[]",
            content_hash="f" * 64,
            compliance_status="pass",
            compliance_violations="[]",
            version=2,
        )
        db.add(listing)
        await db.flush()
        from app.services.work_items import create_work_item

        work_item = await create_work_item(
            db,
            workspace_id=workspace.id,
            actor_user_id=user.id,
            kind="product_launch",
            source="agent",
            title="执行器上下文工作项",
            source_type="product",
            source_id=str(product.id),
        )
        task = AgentTask(
            user_id=user.id,
            workspace_id=workspace.id,
            task_type="agent_run",
            status="running",
            input=(
                '{"instruction":"检查当前 Listing 合规","workspace":"compliance",'
                '"page_context":{'
                f'"product_id":"{product.id}",'
                f'"listing_id":"{listing.id}",'
                f'"work_item_id":"{work_item.id}"'
                "}}"
            ),
            cost=1,
        )
        db.add(task)
        await db.commit()
        task_id = task.id

    await agent_task_executor.execute_agent_task(task_id)

    instruction = captured["instruction"]
    assert "【统一任务上下文】" in instruction
    assert "执行器上下文商品" in instruction
    assert "Executor Context Listing" in instruction
    assert "执行器上下文工作项" in instruction
