"""全局运行配置：环境变量、安全密钥、外部服务与业务开关。

VeyaShip - Global Configuration.

Centralized settings using Pydantic Settings.
All environment variables are loaded and validated here."""

from typing import List, Optional
from pydantic_settings import BaseSettings
from pydantic import model_validator
import json

TRUSTED_FIRST_PARTY_CORS_ORIGINS = [
    "https://veyaship.com",
    "https://www.veyaship.com",
    "https://veyaship-agent.expo.app",
]

DEFAULT_BACKEND_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://localhost:3000",
    "http://localhost",
    "https://localhost",
    *TRUSTED_FIRST_PARTY_CORS_ORIGINS,
]


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    # --- Application ---
    APP_NAME: str = "VeyaShip"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = False
    SECRET_KEY: str = ""                          # 必须通过 .env 设置
    APP_URL: str = "http://localhost:8000"        # 生产环境改为实际域名
    API_V1_PREFIX: str = "/api/v1"
    PROJECT_ROOT: str = "/app"

    @property
    def DOCS_ENABLED(self) -> bool:
        """文档接口仅在 DEBUG 模式下开放。"""
        return bool(self.DEBUG) and bool(self.SECRET_KEY)

    # ── 数据库配置 ────────────────────────────────────────────
    # 连接字符串格式：协议://用户名:密码@地址:端口/数据库名
    # PostgreSQL: postgresql+asyncpg://user:pass@localhost:5432/db
    # SQLite:     sqlite+aiosqlite:///./文件名.db

    POSTGRES_SERVER: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str = "crossborder_ai"          # 数据库名
    POSTGRES_USER: str = "crossborder"            # 数据库用户
    POSTGRES_PASSWORD: str = ""
    DATABASE_URL: Optional[str] = None            # 手动指定的完整连接串
    USE_SQLITE: bool = False                      # True=SQLite开发 False=PostgreSQL生产

    @property
    def DB_URL(self) -> str:
        """获取最终使用的数据库连接字符串。

        规则：
        - USE_SQLITE=True → SQLite 文件数据库（开发用，无需安装）
        - 有 DATABASE_URL → 直接用（生产环境）
        - 否则 → 用各 POSTGRES_* 字段拼接
        """
        if self.USE_SQLITE:
            # 测试/预览可通过 DATABASE_URL 指定独立 SQLite 文件，
            # 避免复用已有开发库而受旧表结构影响。
            if self.DATABASE_URL and str(self.DATABASE_URL).startswith("sqlite"):
                return str(self.DATABASE_URL)
            return "sqlite+aiosqlite:///./crossborder_ai.db"
        return str(self.DATABASE_URL or self._build_pg_url())

    def _build_pg_url(self) -> str:
        """从各字段拼接 PostgreSQL 连接字符串。"""
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_SERVER}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @model_validator(mode="before")
    @classmethod
    def assemble_db_url(cls, values: dict) -> dict:
        """如果没填 DATABASE_URL，自动拼接一个。"""
        if values.get("DATABASE_URL") is None:
            user = values.get("POSTGRES_USER", "crossborder")
            password = values.get("POSTGRES_PASSWORD", "change_this_password")
            server = values.get("POSTGRES_SERVER", "localhost")
            port = values.get("POSTGRES_PORT", 5432)
            db = values.get("POSTGRES_DB", "crossborder_ai")
            values["DATABASE_URL"] = (
                f"postgresql+asyncpg://{user}:{password}@{server}:{port}/{db}"
            )
        return values

    # --- JWT ---
    JWT_SECRET_KEY: str = ""                    # 必须通过 .env 设置
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # --- Data protection ---
    # 敏感字段优先使用独立密钥；旧 JWT 密钥保留为只读回退，避免存量密文失效。
    DATA_ENCRYPTION_KEY: str = ""
    DATA_ENCRYPTION_PREVIOUS_KEYS: str = ""

    # PostgreSQL TLS：生产应使用 verify-ca 或 verify-full。
    DB_SSL_MODE: str = "disable"
    DB_SSL_CA_PATH: str = ""
    DB_SSL_CERT_PATH: str = ""
    DB_SSL_KEY_PATH: str = ""

    # --- Data retention ---
    DATA_RETENTION_ENABLED: bool = True
    DATA_RETENTION_DAYS: int = 90
    DATA_RETENTION_STORE_CHECK_DAYS: int = 180
    DATA_RETENTION_TELEMETRY_DAYS: int = 30
    DATA_RETENTION_BATCH_SIZE: int = 500
    DATA_RETENTION_DRY_RUN: bool = False
    WORKSPACE_ARCHIVE_RETENTION_DAYS: int = 30
    # 首个账期观察默认关闭；生产切换完成后由发布配置显式开启。
    BILLING_OBSERVATION_ENABLED: bool = False
    BILLING_OBSERVATION_DIR: str = "./storage/billing-observations"
    BILLING_OBSERVATION_BATCH_SIZE: int = 500

    # --- CORS ---
    BACKEND_CORS_ORIGINS: List[str] = list(DEFAULT_BACKEND_CORS_ORIGINS)

    @model_validator(mode="before")
    @classmethod
    def parse_cors_origins(cls, values: dict) -> dict:
        origins = values.get("BACKEND_CORS_ORIGINS")
        parsed: List[str]
        if isinstance(origins, str):
            try:
                loaded = json.loads(origins)
                parsed = (
                    [str(origin).strip() for origin in loaded if str(origin).strip()]
                    if isinstance(loaded, list)
                    else [str(loaded).strip()]
                )
            except json.JSONDecodeError:
                parsed = [origins]
        elif isinstance(origins, list):
            parsed = [str(origin).strip() for origin in origins if str(origin).strip()]
        else:
            parsed = list(DEFAULT_BACKEND_CORS_ORIGINS)
        # 第一方 Web 与 Expo Web 生产域名始终受信，避免部署环境变量覆盖后
        # 手机网页版登录、上传和实时接口被浏览器 CORS 拦截。
        for origin in TRUSTED_FIRST_PARTY_CORS_ORIGINS:
            if origin not in parsed:
                parsed.append(origin)
        values["BACKEND_CORS_ORIGINS"] = parsed
        return values

    @model_validator(mode="after")
    def validate_secrets(self) -> "Settings":
        """生产环境（非 SQLite）必须配置 JWT 密钥，防止空密钥伪造登录令牌。

        之前 JWT_SECRET_KEY 为空时只打印 WARNING 继续启动，
        HMAC 用空串签名 → 任何 token 都可伪造，等于没有登录。
        本地开发（USE_SQLITE=true）允许留空，方便开箱即用。
        """
        if not self.USE_SQLITE and not self.JWT_SECRET_KEY:
            raise ValueError(
                "JWT_SECRET_KEY 未配置：生产环境必须设置 JWT_SECRET_KEY，"
                "否则任何人都能伪造登录令牌"
            )
        return self

    # --- Qdrant ---
    QDRANT_HOST: str = "localhost"
    QDRANT_PORT: int = 6333
    QDRANT_COLLECTION: str = "crossborder_embeddings"

    @property
    def QDRANT_URL(self) -> str:
        return f"http://{self.QDRANT_HOST}:{self.QDRANT_PORT}"

    # --- DeepSeek ---
    DEEPSEEK_API_KEY: Optional[str] = None
    DEEPSEEK_MODEL: str = "deepseek-v4-flash"  # 2026年7月更新：deepseek-chat 已弃用，改用 v4 系列
    DEEPSEEK_TEMPERATURE: float = 0.7

    # --- Replicate ---
    REPLICATE_API_KEY: Optional[str] = None
    REPLICATE_MODEL: str = "black-forest-labs/flux-schnell"
    # 参考图商品场景必须显式配置支持图像输入的模型；缺失时明确报错而非降级。
    REPLICATE_IMAGE_REFERENCE_MODEL: str = "bytedance/seedream-4"
    REPLICATE_IMAGE_REFERENCE_INPUT_FIELD: str = "image_input"
    # 图片编辑模型按操作拆分；未配置时明确关闭对应能力。
    REPLICATE_IMAGE_INPAINT_MODEL: str = ""
    REPLICATE_IMAGE_OUTPAINT_MODEL: str = ""
    REPLICATE_IMAGE_REMOVE_MODEL: str = ""

    # --- Aliyun DashScope (通义万相) ---
    ALIYUN_DASHSCOPE_API_KEY: Optional[str] = None
    ALIYUN_IMAGE_MODEL: str = "wan2.2-t2i-plus"
    ALIYUN_ASR_BASE_URL: str = (
        "https://dashscope.aliyuncs.com/compatible-mode/v1"
    )
    ALIYUN_ASR_MODEL: str = "qwen3-asr-flash"
    ALIYUN_ASR_TIMEOUT_SECONDS: float = 18.0
    # 豆包语音识别优先复用即梦 Ark Key；独立 Key 只用于跨项目隔离部署。
    DOUBAO_ASR_API_KEY: Optional[str] = None
    DOUBAO_ASR_BASE_URL: str = "https://openspeech.bytedance.com/api/v3"
    DOUBAO_ASR_RESOURCE_ID: str = "volc.bigasr.auc_turbo"
    DOUBAO_ASR_TIMEOUT_SECONDS: float = 20.0
    DOUBAO_ASR_TRANSCODE_TIMEOUT_SECONDS: float = 20.0
    ASR_TOTAL_TIMEOUT_SECONDS: float = 45.0
    DOUBAO_ASR_CIRCUIT_FAILURE_THRESHOLD: int = 3
    DOUBAO_ASR_CIRCUIT_COOLDOWN_SECONDS: float = 300.0
    # 营销视频配音使用豆包 V3 TTS；独立 Key 留空时复用即梦 Ark Key。
    DOUBAO_TTS_API_KEY: Optional[str] = None
    DOUBAO_TTS_BASE_URL: str = "https://openspeech.bytedance.com/api/v3"
    DOUBAO_TTS_RESOURCE_ID: str = "seed-tts-2.0"
    DOUBAO_TTS_VOICE_ID: str = "zh_female_shuangkuaisisi_moon_bigtts"
    DOUBAO_TTS_TIMEOUT_SECONDS: float = 60.0
    # 第二阶段流式语音识别：与文件极速版资源分开配置，未开通时自动回退批处理。
    MOBILE_VOICE_STREAMING_ENABLED: bool = True
    DOUBAO_STREAM_ASR_API_KEY: Optional[str] = None
    DOUBAO_STREAM_ASR_APP_KEY: Optional[str] = None
    DOUBAO_STREAM_ASR_ACCESS_KEY: Optional[str] = None
    DOUBAO_STREAM_ASR_WS_URL: str = (
        "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async"
    )
    DOUBAO_STREAM_ASR_RESOURCE_ID: str = "volc.seedasr.sauc.concurrent"
    DOUBAO_STREAM_ASR_MODEL: str = "bigmodel"
    VOICE_STREAM_TICKET_TTL_SECONDS: int = 60
    VOICE_STREAM_IDLE_TIMEOUT_SECONDS: float = 10.0
    VOICE_STREAM_FINAL_TIMEOUT_SECONDS: float = 5.0
    VOICE_STREAM_CHUNK_MS: int = 100
    # 商品图片工作台的本地素材目录；上传后统一转码并去除原始元数据。
    IMAGE_STORAGE_DIR: str = "./storage/images"
    MAX_IMAGE_UPLOAD_BYTES: int = 12 * 1024 * 1024
    # 用户头像只保存 512px WebP，作为账号资料而非工作区素材。
    AVATAR_STORAGE_DIR: str = "./storage/avatars"
    # 移动端语音先落私有临时目录，转写成功后只保留短期审计素材。
    AUDIO_STORAGE_BACKEND: str = "local"
    AUDIO_STORAGE_DIR: str = "./storage/audio"
    AUDIO_OBJECT_PREFIX: str = "private/audio"
    MAX_AUDIO_UPLOAD_BYTES: int = 25 * 1024 * 1024
    MOBILE_VOICE_MAX_BYTES: int = 10 * 1024 * 1024
    MOBILE_VOICE_MAX_DURATION_MS: int = 60_000
    AUDIO_RETENTION_HOURS: int = 24
    S3_BUCKET: str = ""
    S3_REGION: str = ""
    S3_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_USE_PATH_STYLE: bool = False
    S3_SERVER_SIDE_ENCRYPTION: str = "AES256"
    # 公共图片只写显式发布对象，通过 CDN 或公共 Bucket 返回稳定 HTTPS URL。
    PUBLIC_MEDIA_BASE_URL: str = ""
    PUBLIC_MEDIA_S3_BUCKET: str = ""
    PUBLIC_MEDIA_PREFIX: str = "public/images"
    # IP 图片初筛复用百炼 Key，模型和地址由平台配置，不暴露给卖家。
    IP_VISION_MODEL: str = "qwen3-vl-plus"
    IP_VISION_BASE_URL: str = "https://dashscope.aliyuncs.com/compatible-mode/v1"
    # 平台政策 RAG 复用阿里云百炼 Key，向量维度必须与 Qdrant Collection 一致。
    POLICY_EMBEDDING_ENABLED: bool = True
    POLICY_EMBEDDING_MODEL: str = "text-embedding-v4"
    POLICY_EMBEDDING_DIMENSION: int = 1024
    POLICY_EMBEDDING_BASE_URL: str = (
        "https://dashscope.aliyuncs.com/compatible-mode/v1"
    )
    POLICY_QDRANT_COLLECTION: str = "platform_policies"

    # --- MiniMax Video ---
    MINIMAX_API_KEY: Optional[str] = None
    MINIMAX_VIDEO_BASE_URL: str = "https://api.minimax.cn"
    MINIMAX_VIDEO_MODEL: str = "MiniMax-H3-Lite"
    MINIMAX_VIDEO_RESOLUTION: str = "480P"
    # T2A 与视频接口使用不同域名和凭据组合；GroupId 缺失时只关闭配音能力。
    MINIMAX_GROUP_ID: str = ""
    MINIMAX_TTS_BASE_URL: str = "https://api.minimaxi.com"
    MINIMAX_TTS_MODEL: str = "speech-02-hd"
    MINIMAX_TTS_VOICE_ID: str = "English_Graceful_Lady"

    # --- 即梦 / Seedance（火山方舟）---
    JIMENG_API_KEY: Optional[str] = None
    JIMENG_VIDEO_BASE_URL: str = "https://ark.cn-beijing.volces.com/api/v3"
    JIMENG_VIDEO_MODEL: str = "doubao-seedance-2-0-260128"
    JIMENG_VIDEO_RESOLUTION: str = "720P"

    # --- Seedream 图片（火山方舟）---
    # 独立 Key 可选；未配置时复用同一个 Ark 账号下的 JIMENG_API_KEY。
    SEEDREAM_API_KEY: Optional[str] = None
    SEEDREAM_BASE_URL: str = "https://ark.cn-beijing.volces.com/api/v3"
    SEEDREAM_IMAGE_MODEL: str = "doubao-seedream-5-5-261028"
    VIDEO_STORAGE_DIR: str = "./storage/videos"

    # --- Shopify ---
    SHOPIFY_API_KEY: Optional[str] = None
    SHOPIFY_API_SECRET: Optional[str] = None
    SHOPIFY_REDIRECT_URI: Optional[str] = None
    SHOPIFY_API_VERSION: str = "2026-10"
    # 自动动作的硬性退款护栏，与具体路由解耦，便于统一配置。
    MAX_REFUND_AMOUNT: float = 100.0
    MAX_DAILY_REFUND_TOTAL: float = 300.0

    # --- Amazon SP-API ---
    AMAZON_APP_ID: Optional[str] = None
    AMAZON_CLIENT_ID: Optional[str] = None
    AMAZON_CLIENT_SECRET: Optional[str] = None
    AMAZON_REDIRECT_URI: Optional[str] = None

    # --- Amazon 市场数据（Jungle Scout）---
    # 仅用于竞品、搜索量和销量第三方估算；卖家店铺授权仍走 SP-API。
    JUNGLE_SCOUT_KEY_NAME: Optional[str] = None
    JUNGLE_SCOUT_API_KEY: Optional[str] = None
    JUNGLE_SCOUT_MARKETPLACE: str = "us"

    # --- Temu Partner Platform ---
    TEMU_APP_KEY: Optional[str] = None
    TEMU_APP_SECRET: Optional[str] = None
    TEMU_REDIRECT_URI: Optional[str] = None
    TEMU_DEFAULT_REGION: str = "global"

    # --- 广告投放 ---
    # 这里只保存平台级 OAuth 应用配置；用户广告账户凭据必须走加密连接表。
    META_AD_APP_ID: Optional[str] = None
    META_AD_APP_SECRET: Optional[str] = None
    META_AD_REDIRECT_URI: Optional[str] = None
    META_AD_API_VERSION: str = ""
    GOOGLE_OAUTH_CLIENT_ID: Optional[str] = None
    GOOGLE_OAUTH_CLIENT_SECRET: Optional[str] = None
    GOOGLE_OAUTH_REDIRECT_URI: Optional[str] = None
    GOOGLE_ADS_API_VERSION: str = "v26"
    GOOGLE_ADS_CUSTOMER_ID: Optional[str] = None
    GOOGLE_ADS_DEVELOPER_TOKEN: Optional[str] = None
    GOOGLE_ADS_LOGIN_CUSTOMER_ID: Optional[str] = None
    GOOGLE_ADS_BUSINESS_NAME: str = "VeyaShip"
    GOOGLE_ADS_FINAL_URL: str = "https://veyaship.com"
    # 默认关闭真实扣费发布；审批与端到端验收完成后再显式打开。
    AD_LAUNCH_LIVE_PUBLISH_ENABLED: bool = False

    # --- Creem.io ---
    AUTO_PAYMENT_ENABLED: bool = False
    CREEM_API_KEY: Optional[str] = None
    CREEM_WEBHOOK_SECRET: Optional[str] = None
    CREEM_PUBLISHABLE_KEY: Optional[str] = None
    CREEM_PRODUCT_STANDARD_MONTHLY: Optional[str] = None
    CREEM_PRODUCT_STANDARD_YEARLY: Optional[str] = None
    CREEM_PRODUCT_PROFESSIONAL_MONTHLY: Optional[str] = None
    CREEM_PRODUCT_PROFESSIONAL_YEARLY: Optional[str] = None

    # --- Scraping API (1688 etc.) ---
    # 服务商级别配置，对接 Open Claw / Onebound 等数据接口
    # 用户无需感知，由 VeyaShip 统一提供
    ONEBOUND_API_KEY: Optional[str] = None
    ONEBOUND_API_SECRET: Optional[str] = None
    # Just One API 的 1688 商品详情 Token；网页配置优先于环境变量。
    JUSTONE_API_TOKEN: Optional[str] = None

    # --- Redis ---
    REDIS_URL: Optional[str] = None

    # --- WeChat Mini Program ---
    WEIXIN_APP_ID: Optional[str] = None
    WEIXIN_APP_SECRET: Optional[str] = None

    # --- Logging ---
    LOG_LEVEL: str = "INFO"

    # --- Observability ---
    # 设置 SENTRY_DSN 后自动接入 Sentry 错误告警（未设置则跳过）
    SENTRY_DSN: str = ""
    SENTRY_TRACES_SAMPLE_RATE: float = 0.1

    # --- 移动端发布与账号邮件 ---
    MOBILE_MIN_VERSION: str = "1.0.0"
    MOBILE_RECOMMENDED_VERSION: str = "1.0.0"
    MOBILE_FORCE_UPDATE_BELOW: str = "1.0.0"
    MOBILE_DOWNLOAD_URL: str = "https://veyaship.com/#download"
    PUBLIC_APP_URL: str = "https://veyaship.com"
    RESEND_API_KEY: Optional[str] = None
    PASSWORD_RESET_FROM_EMAIL: str = "VeyaShip <no-reply@veyaship.com>"

    # --- Admin ---
    # 平台管理员邮箱列表（可配置多个），有权限审批套餐升级申请等后台操作。
    # 通过 require_admin 依赖校验，生产环境用 .env 覆盖。
    ADMIN_EMAILS: List[str] = ["admin@veyaship.com"]

    class Config:
        env_file = "../.env"      # .env 在项目根目录（相对于 backend/ 目录）
        env_file_encoding = "utf-8"
        case_sensitive = True
        extra = "ignore"


settings = Settings()
