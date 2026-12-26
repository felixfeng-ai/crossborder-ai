"""生产部署脚本与镜像契约测试。"""

from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_DIR = BACKEND_DIR.parent


def test_production_deploy_migrates_before_starting_backend() -> None:
    script = (PROJECT_DIR / "deploy.sh").read_text(encoding="utf-8")

    assert "alembic stamp head" not in script
    assert "init_db() 自动调用 create_all" not in script
    database_start = script.index(
        "docker compose -f docker-compose.prod.yml up -d postgres qdrant"
    )
    migration = script.index(
        "backend alembic upgrade head"
    )
    full_start = script.index(
        "docker compose -f docker-compose.prod.yml up -d\n"
    )
    assert database_start < migration < full_start


def test_backend_image_contains_alembic_configuration() -> None:
    dockerfile = (BACKEND_DIR / "Dockerfile").read_text(encoding="utf-8")

    assert "COPY ./alembic.ini /app/alembic.ini" in dockerfile


def test_production_deploy_injects_google_oauth_configuration() -> None:
    workflow = (
        PROJECT_DIR.parent / ".github" / "workflows" / "deploy.yml"
    ).read_text(encoding="utf-8")

    assert "secrets.GOOGLE_OAUTH_CLIENT_ID" in workflow
    assert "secrets.GOOGLE_OAUTH_CLIENT_SECRET" in workflow
    assert "secrets.GOOGLE_OAUTH_REDIRECT_URI" in workflow
    assert "GOOGLE_ADS_CUSTOMER_ID" in workflow
    assert "Google OAuth 写入服务器环境失败" in workflow


def test_cicd_deploy_tracks_expected_migration_head() -> None:
    """自动部署必须升级到仓库声明的 head，不能继续硬编码旧 revision。"""

    script = (
        PROJECT_DIR / "deploy" / "veyaship" / "cicd-deploy.sh"
    ).read_text(encoding="utf-8")

    assert 'migrations/EXPECTED_HEAD' in script
    assert 'alembic upgrade "$EXPECTED_HEAD"' in script
    assert "091_creem_billing_event_loop" not in script
    assert 'INSERT INTO alembic_version(version_num) VALUES($1)' in script
