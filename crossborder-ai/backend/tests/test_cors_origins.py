"""生产 Web 与 Expo Web 的第一方 CORS 白名单回归测试。"""

from app.core.config import Settings


def test_default_cors_allows_web_and_expo_hosting():
    settings = Settings(USE_SQLITE=True, JWT_SECRET_KEY="test-secret")

    assert "https://veyaship.com" in settings.BACKEND_CORS_ORIGINS
    assert "https://veyaship-agent.expo.app" in settings.BACKEND_CORS_ORIGINS


def test_explicit_cors_environment_keeps_first_party_origins():
    settings = Settings(
        USE_SQLITE=True,
        JWT_SECRET_KEY="test-secret",
        BACKEND_CORS_ORIGINS='["https://partner.example.com"]',
    )

    assert "https://partner.example.com" in settings.BACKEND_CORS_ORIGINS
    assert "https://veyaship.com" in settings.BACKEND_CORS_ORIGINS
    assert "https://veyaship-agent.expo.app" in settings.BACKEND_CORS_ORIGINS


def test_non_https_or_unknown_expo_origin_is_not_added():
    settings = Settings(
        USE_SQLITE=True,
        JWT_SECRET_KEY="test-secret",
        BACKEND_CORS_ORIGINS=["https://untrusted.example.com"],
    )

    assert "https://untrusted.example.com" in settings.BACKEND_CORS_ORIGINS
    assert "https://veyaship-agent--preview.expo.app" not in settings.BACKEND_CORS_ORIGINS
