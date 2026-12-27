"""核验素材复盘页面操作后的数据库持久化结果。"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import date
from pathlib import Path
from uuid import UUID

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _database_url_from_argv() -> str | None:
    """在导入应用前固定隔离数据库地址。"""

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

from sqlalchemy import func, or_, select  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402

from app.models.agent_work import WorkItem  # noqa: E402
from app.models.credit_transaction import CreditTransaction  # noqa: E402
from app.models.marketing_analytics import MarketingDecisionRecommendation  # noqa: E402
from app.models.workspace_credit_wallet import WorkspaceCreditWallet  # noqa: E402


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="核验素材复盘 E2E 持久化状态")
    parser.add_argument("--database-url", required=True)
    parser.add_argument("--workspace-id", required=True)
    parser.add_argument("--from", dest="from_date", default=None)
    parser.add_argument("--to", dest="to_date", default=None)
    parser.add_argument(
        "--require-accepted",
        action="store_true",
        help="要求已有一条建议被接受并创建工作项",
    )
    parser.add_argument(
        "--expect-plan-credits",
        type=int,
        default=None,
        help="可选：要求验收后工作区套餐积分保持不变",
    )
    parser.add_argument(
        "--expect-creative-review-credit-transactions",
        type=int,
        default=None,
        help="可选：要求素材复盘相关扣费流水数量符合预期",
    )
    return parser.parse_args()


def assert_safe_database_url(url: str) -> None:
    lowered = url.lower()
    if "veyaship.com" in lowered:
        raise SystemExit("拒绝核验生产域名数据库")
    if lowered.startswith("sqlite"):
        return
    if "localhost" in lowered or "127.0.0.1" in lowered:
        return
    raise SystemExit("只允许本机 SQLite 或 localhost 测试数据库")


async def verify(args: argparse.Namespace) -> dict:
    workspace_id = UUID(args.workspace_id)
    from_date = date.fromisoformat(args.from_date) if args.from_date else None
    to_date = date.fromisoformat(args.to_date) if args.to_date else None
    engine = create_async_engine(args.database_url, echo=False)
    try:
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        async with session_factory() as db:
            query = select(MarketingDecisionRecommendation).where(
                MarketingDecisionRecommendation.workspace_id == workspace_id,
                MarketingDecisionRecommendation.entity_type == "creative_asset",
            )
            records = (await db.execute(query)).scalars().all()
            if from_date and to_date:
                prefix = f"creative_review:{from_date.isoformat()}:{to_date.isoformat()}:"
                records = [
                    item
                    for item in records
                    if (item.dedupe_key or "").startswith(prefix)
                ]

            decision_types = sorted({item.decision_type for item in records})
            expected_types = {
                "creative_continue",
                "creative_rework",
                "creative_next_test",
            }
            accepted = [item for item in records if item.status == "accepted"]
            accepted_work_items = []
            for record in accepted:
                work_item = (
                    await db.execute(
                        select(WorkItem).where(
                            WorkItem.workspace_id == workspace_id,
                            WorkItem.kind == "marketing_creative_review",
                            WorkItem.source_type == "marketing_recommendation",
                            WorkItem.source_id == str(record.id),
                        )
                    )
                ).scalar_one_or_none()
                if work_item is not None:
                    accepted_work_items.append(str(work_item.id))
            wallet = await db.get(WorkspaceCreditWallet, workspace_id)
            creative_credit_transaction_count = int(
                (
                    await db.execute(
                        select(func.count())
                        .select_from(CreditTransaction)
                        .where(
                            CreditTransaction.workspace_id == workspace_id,
                            or_(
                                CreditTransaction.feature.ilike("%creative%"),
                                CreditTransaction.reference_type
                                == "marketing_recommendation",
                            ),
                        )
                    )
                ).scalar_one()
            )

            passed = (
                bool(records)
                and set(decision_types) == expected_types
                and (not args.require_accepted or bool(accepted_work_items))
                and (
                    args.expect_plan_credits is None
                    or (
                        wallet is not None
                        and int(wallet.plan_credits or 0)
                        == args.expect_plan_credits
                    )
                )
                and (
                    args.expect_creative_review_credit_transactions is None
                    or creative_credit_transaction_count
                    == args.expect_creative_review_credit_transactions
                )
            )
            return {
                "passed": passed,
                "recommendationCount": len(records),
                "decisionTypes": decision_types,
                "acceptedCount": len(accepted),
                "acceptedWorkItemIds": accepted_work_items,
                "planCredits": int(wallet.plan_credits or 0) if wallet else None,
                "purchasedCredits": (
                    int(wallet.purchased_credits or 0) if wallet else None
                ),
                "reservedCredits": (
                    int(wallet.reserved_credits or 0) if wallet else None
                ),
                "creativeReviewCreditTransactionCount": (
                    creative_credit_transaction_count
                ),
            }
    finally:
        await engine.dispose()


async def main() -> None:
    args = parse_args()
    assert_safe_database_url(args.database_url)
    report = await verify(args)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if not report["passed"]:
        raise SystemExit(2)


if __name__ == "__main__":
    asyncio.run(main())
