"""为营销素材复盘真实页面验收写入隔离 SQLite 数据。

只允许写入本机 SQLite 或 localhost 测试库，避免误触生产数据。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from uuid import UUID

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _database_url_from_argv() -> str | None:
    """在导入应用配置前提取数据库地址，防止先连到默认开发库。"""

    if "--database-url" not in sys.argv:
        return None
    index = sys.argv.index("--database-url")
    if index + 1 >= len(sys.argv):
        return None
    return sys.argv[index + 1]


_cli_database_url = _database_url_from_argv()
if _cli_database_url and _cli_database_url.lower().startswith("sqlite"):
    os.environ["USE_SQLITE"] = "true"
    os.environ["DATABASE_URL"] = _cli_database_url
    os.environ.setdefault("SECRET_KEY", "creative-review-e2e-only-app-secret")
    os.environ.setdefault("JWT_SECRET_KEY", "creative-review-e2e-only-jwt-secret")

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine  # noqa: E402

import app.models  # noqa: F401,E402  # 导入全部模型，确保 SQLite 建表完整
from app.core.database import Base  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.credit_wallet import CreditWallet  # noqa: E402
from app.models.marketing_campaign import MarketingCampaign  # noqa: E402
from app.models.marketing_profit import (  # noqa: E402
    MarketingAdMetricDailyFact,
    MarketingCommerceOrderFact,
)
from app.models.user import User  # noqa: E402
from app.models.workspace import Workspace, WorkspaceMember  # noqa: E402
from app.models.workspace_credit_wallet import WorkspaceCreditWallet  # noqa: E402


TEST_USER_ID = UUID("6a7c0000-0000-4000-8000-000000000001")
TEST_WORKSPACE_ID = UUID("6a7c0000-0000-4000-8000-000000000002")
TEST_CAMPAIGN_ID = UUID("6a7c0000-0000-4000-8000-000000000003")
TEST_EMAIL = "creative-review-e2e@example.com"
TEST_PASSWORD = "CreativeReview123!"
# Professional 登录时会按套餐校准到当月 3000 积分，种子保持一致避免误判扣费。
TEST_PLAN_CREDITS = 3000


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="写入素材复盘隔离验收数据")
    parser.add_argument(
        "--database-url",
        required=True,
        help="仅允许本机 SQLite 或 localhost 测试数据库连接串",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="重建本机 SQLite 表，绝不用于生产库",
    )
    return parser.parse_args()


def assert_safe_database_url(url: str, *, reset: bool) -> None:
    """拒绝远程生产库，避免验收脚本造成真实数据污染。"""

    lowered = url.lower()
    if "veyaship.com" in lowered:
        raise SystemExit("拒绝向生产域名写入素材复盘验收数据")
    if lowered.startswith("sqlite"):
        return
    if ("localhost" in lowered or "127.0.0.1" in lowered) and not reset:
        return
    if reset:
        raise SystemExit("--reset 只允许用于本机 SQLite")
    raise SystemExit("只允许本机 SQLite 或 localhost 测试数据库")


async def seed_database(database_url: str, *, reset: bool) -> dict:
    """创建三类创意事实，供继续投放、重做和下一轮测试建议使用。"""

    engine = create_async_engine(database_url, echo=False)
    try:
        if reset:
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.drop_all)
                await connection.run_sync(Base.metadata.create_all)
        else:
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)

        session_factory = async_sessionmaker(
            engine,
            class_=AsyncSession,
            expire_on_commit=False,
        )
        async with session_factory() as db:
            await _seed_rows(db)
            await db.commit()

        today = date.today()
        return {
            "email": TEST_EMAIL,
            "password": TEST_PASSWORD,
            "userId": str(TEST_USER_ID),
            "workspaceId": str(TEST_WORKSPACE_ID),
            "campaignId": str(TEST_CAMPAIGN_ID),
            "from": (today - timedelta(days=6)).isoformat(),
            "to": today.isoformat(),
            "creatives": [
                "creative-winner",
                "creative-loser",
                "creative-small-sample",
            ],
        }
    finally:
        await engine.dispose()


async def _seed_rows(db: AsyncSession) -> None:
    """写入可登录账号、工作区和完整/不完整利润事实。"""

    user = User(
        id=TEST_USER_ID,
        email=TEST_EMAIL,
        username="素材复盘验收",
        password_hash=hash_password(TEST_PASSWORD),
        credits=TEST_PLAN_CREDITS,
        plan="professional",
    )
    db.add(user)
    db.add(
        CreditWallet(
            user_id=TEST_USER_ID,
            plan_credits=TEST_PLAN_CREDITS,
            purchased_credits=0,
        )
    )
    await db.flush()

    workspace = Workspace(
        id=TEST_WORKSPACE_ID,
        name="素材复盘验收工作区",
        slug="creative-review-e2e-workspace",
        type="personal",
        owner_user_id=TEST_USER_ID,
        status="active",
        settings_json=json.dumps({"timezone": "Asia/Shanghai"}),
    )
    db.add(workspace)
    db.add(
        WorkspaceMember(
            workspace_id=TEST_WORKSPACE_ID,
            user_id=TEST_USER_ID,
            role="owner",
            status="active",
        )
    )
    db.add(
        WorkspaceCreditWallet(
            workspace_id=TEST_WORKSPACE_ID,
            plan_credits=TEST_PLAN_CREDITS,
            purchased_credits=0,
            reserved_credits=0,
        )
    )
    campaign = MarketingCampaign(
        id=TEST_CAMPAIGN_ID,
        user_id=TEST_USER_ID,
        workspace_id=TEST_WORKSPACE_ID,
        title="圣诞香薰素材活动",
        platform="tiktok",
        market="US",
        status="active",
    )
    db.add(campaign)
    await db.flush()

    report_date = date.today() - timedelta(days=1)
    order_time = datetime.combine(report_date, time(10, tzinfo=timezone.utc))
    db.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=TEST_USER_ID,
                workspace_id=TEST_WORKSPACE_ID,
                provider="meta",
                source="meta_ads",
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                spend=Decimal("100"),
                spend_base=Decimal("100"),
                creative_id="creative-winner",
                marketing_campaign_id=TEST_CAMPAIGN_ID,
                exchange_rate=Decimal("1"),
            ),
            MarketingCommerceOrderFact(
                user_id=TEST_USER_ID,
                workspace_id=TEST_WORKSPACE_ID,
                channel="shopify",
                external_order_id="creative-review-order-winner",
                order_created_at=order_time,
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                gross_revenue=Decimal("260"),
                net_revenue=Decimal("260"),
                variable_profit_before_ads=Decimal("142"),
                marketing_campaign_id=TEST_CAMPAIGN_ID,
                creative_id="creative-winner",
                attribution_type="confirmed",
                attribution_status="attributed",
                data_quality="complete",
            ),
            MarketingAdMetricDailyFact(
                user_id=TEST_USER_ID,
                workspace_id=TEST_WORKSPACE_ID,
                provider="meta",
                source="meta_ads",
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                spend=Decimal("120"),
                spend_base=Decimal("120"),
                creative_id="creative-loser",
                marketing_campaign_id=TEST_CAMPAIGN_ID,
                exchange_rate=Decimal("1"),
            ),
            MarketingCommerceOrderFact(
                user_id=TEST_USER_ID,
                workspace_id=TEST_WORKSPACE_ID,
                channel="shopify",
                external_order_id="creative-review-order-loser",
                order_created_at=order_time + timedelta(hours=1),
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                gross_revenue=Decimal("55"),
                net_revenue=Decimal("55"),
                variable_profit_before_ads=Decimal("102"),
                marketing_campaign_id=TEST_CAMPAIGN_ID,
                creative_id="creative-loser",
                attribution_type="confirmed",
                attribution_status="attributed",
                data_quality="complete",
            ),
            MarketingAdMetricDailyFact(
                user_id=TEST_USER_ID,
                workspace_id=TEST_WORKSPACE_ID,
                provider="meta",
                source="meta_ads",
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                spend=Decimal("8"),
                spend_base=Decimal("8"),
                creative_id="creative-small-sample",
                marketing_campaign_id=TEST_CAMPAIGN_ID,
                exchange_rate=Decimal("1"),
            ),
            MarketingCommerceOrderFact(
                user_id=TEST_USER_ID,
                workspace_id=TEST_WORKSPACE_ID,
                channel="shopify",
                external_order_id="creative-review-order-small",
                order_created_at=order_time + timedelta(hours=2),
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                gross_revenue=Decimal("12"),
                net_revenue=Decimal("12"),
                variable_profit_before_ads=Decimal("10"),
                marketing_campaign_id=TEST_CAMPAIGN_ID,
                creative_id="creative-small-sample",
                attribution_type="confirmed",
                attribution_status="attributed",
                data_quality="incomplete",
                warnings_json='["missing_cost"]',
            ),
        ]
    )


async def main() -> None:
    args = parse_args()
    assert_safe_database_url(args.database_url, reset=args.reset)
    result = await seed_database(args.database_url, reset=args.reset)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
