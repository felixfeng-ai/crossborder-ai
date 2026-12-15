"""为已有图片素材回填网格缩略图和详情预览图。

默认只统计缺口，不写文件；确认后使用 --apply 执行幂等回填。
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def parse_args() -> argparse.Namespace:
    """解析批量数量与执行开关。"""

    parser = argparse.ArgumentParser(
        description="VeyaShip 图片素材派生图回填",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=0,
        help="最多检查多少条素材；0 表示全部",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="真实生成并落盘；未指定时仅 dry-run",
    )
    return parser.parse_args()


def _safe_source_path(storage_key: str, storage_dir: str) -> Path:
    """校验数据库存储键不会逃出素材目录。"""

    root = Path(storage_dir).resolve()
    source = (root / storage_key).resolve()
    if root not in source.parents:
        raise ValueError("素材存储路径无效")
    return source


async def main() -> None:
    """分批统计或回填缺失的派生图。"""

    args = parse_args()
    # 解析参数后再加载应用配置，保证无生产密钥时 --help 仍可正常使用。
    from sqlalchemy import select

    from app.core.config import settings
    from app.core.database import async_session_factory
    from app.models.image_asset import ImageAsset
    from app.services.image_derivatives import (
        IMAGE_DERIVATIVE_SPECS,
        derivative_file_path,
        generate_image_derivatives,
    )

    async with async_session_factory() as db:
        query = (
            select(ImageAsset)
            .where(ImageAsset.deleted_at.is_(None))
            .order_by(ImageAsset.created_at, ImageAsset.id)
        )
        if args.limit > 0:
            query = query.limit(args.limit)
        assets = list((await db.execute(query)).scalars().all())

    summary = {
        "mode": "apply" if args.apply else "dry-run",
        "checked": len(assets),
        "already_complete": 0,
        "missing_source": 0,
        "would_generate": 0,
        "generated": 0,
        "failed": 0,
    }
    for asset in assets:
        pending = [
            variant
            for variant in IMAGE_DERIVATIVE_SPECS
            if not derivative_file_path(asset.id, variant).is_file()
        ]
        if not pending:
            summary["already_complete"] += 1
            continue
        try:
            source = _safe_source_path(
                asset.storage_key,
                settings.IMAGE_STORAGE_DIR,
            )
        except ValueError:
            summary["missing_source"] += 1
            continue
        if not source.is_file():
            summary["missing_source"] += 1
            continue
        if not args.apply:
            summary["would_generate"] += 1
            continue
        try:
            await asyncio.to_thread(generate_image_derivatives, asset.id, source)
            summary["generated"] += 1
        except Exception as exc:
            # 单张异常不终止整批回填，失败数量在汇总中可审计。
            summary["failed"] += 1
            print(f"asset={asset.id} 回填失败: {exc}", file=sys.stderr)

    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
