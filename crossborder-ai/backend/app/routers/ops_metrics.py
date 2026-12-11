"""管理员生产运营指标接口。"""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import require_admin
from app.services.ops_metrics import collect_ops_metrics


router = APIRouter(prefix="/admin/ops-metrics", tags=["生产运营指标"])


@router.get("")
async def get_ops_metrics(
    _admin=Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await collect_ops_metrics(db)
