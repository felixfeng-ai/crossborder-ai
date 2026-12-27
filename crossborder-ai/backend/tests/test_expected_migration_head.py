"""正式迁移 head 清单必须不受服务器残留迁移文件影响。"""

import shutil
from pathlib import Path

from app.core.database import get_expected_migration_head


def test_expected_head_uses_manifest_when_stray_head_exists(tmp_path: Path):
    source = Path(__file__).resolve().parents[1] / "migrations"
    target = tmp_path / "migrations"
    shutil.copytree(source, target)
    (target / "versions" / "999_untracked_stale.py").write_text(
        'revision = "999_untracked_stale"\n'
        'down_revision = "086_marketing_decision"\n',
        encoding="utf-8",
    )

    assert (
        get_expected_migration_head(target)
        == "094_mobile_credit_reservations"
    )
