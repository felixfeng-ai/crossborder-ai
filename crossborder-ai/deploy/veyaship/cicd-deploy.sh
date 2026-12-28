#!/usr/bin/env bash
# VeyaShip 生产部署脚本：同步代码、构建前后端、执行迁移、重启并检查健康状态。
set -euo pipefail

REPO_ROOT="${VEYASHIP_REPO_ROOT:-/opt/veyaship}"
PROJECT_DIR="$REPO_ROOT/crossborder-ai"
WEB_ROOT="${VEYASHIP_WEB_ROOT:-/var/www/veyaship}"
SERVICE_NAME="${VEYASHIP_SERVICE_NAME:-veyaship-backend.service}"
ENV_FILE="$PROJECT_DIR/.env"

echo "===== VeyaShip 部署开始 $(date '+%F %T') ====="

deployment_error() {
  local exit_code=$?
  echo "::error::VeyaShip deploy failed at line ${BASH_LINENO[0]}: ${BASH_COMMAND} (exit ${exit_code})"
  exit "${exit_code}"
}
trap deployment_error ERR

# 生产密钥只在服务器生成并落盘，不进入仓库或 Actions 日志。
ensure_env_value() {
  local key="$1"
  local value="$2"
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    if ! grep -Eq "^${key}=.+$" "$ENV_FILE"; then
      sed -i "s|^${key}=.*|${key}=${value}|" "$ENV_FILE"
    fi
  else
    printf '\n%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

ensure_random_env_secret() {
  local key="$1"
  if grep -Eq "^${key}=.+$" "$ENV_FILE" 2>/dev/null; then
    return
  fi
  local generated
  generated="$(openssl rand -base64 48)"
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${generated}|" "$ENV_FILE"
  else
    printf '\n%s=%s\n' "$key" "$generated" >> "$ENV_FILE"
  fi
}

touch "$ENV_FILE"
chmod 600 "$ENV_FILE"

# 独立数据密钥用于新写入的敏感字段；旧 JWT 派生密文仍可回退解密。
ensure_random_env_secret "DATA_ENCRYPTION_KEY"

BACKUP_KEY_FILE="/etc/veyaship/backup.key"
install -d -m 700 /etc/veyaship
if [ ! -s "$BACKUP_KEY_FILE" ]; then
  (
    umask 077
    openssl rand -base64 48 > "$BACKUP_KEY_FILE"
  )
fi
chmod 600 "$BACKUP_KEY_FILE"
ensure_env_value "BACKUP_ENCRYPTION_KEY_FILE" "$BACKUP_KEY_FILE"
ensure_env_value "BACKUP_ENCRYPTION_REQUIRED" "1"

echo "[0/6] 生产加密密钥已就绪"

if [ "${VEYASHIP_SKIP_SYNC:-0}" = "1" ]; then
  echo "[1/6] 使用 GitHub Actions 上传的代码"
else
  cd "$REPO_ROOT"
  for attempt in 1 2 3 4 5; do
    if timeout 45s git -c http.version=HTTP/1.1 fetch origin main; then
      git reset --hard origin/main
      echo "[1/6] 代码已同步到 $(git log --oneline -1)"
      break
    fi
    echo "[1/6] git fetch 失败（第 ${attempt} 次），5 秒后重试..."
    sleep 5
    if [ "$attempt" -eq 5 ]; then
      echo "git fetch 连续 5 次失败，终止部署"
      exit 1
    fi
  done
fi

MODEL_PATH="$PROJECT_DIR/backend/storage/rembg/models/u2netp/u2netp.onnx"
if [ ! -s "$MODEL_PATH" ]; then
  mkdir -p "$(dirname "$MODEL_PATH")"
  curl --fail --location --retry 5 --retry-delay 2 --connect-timeout 20 --max-time 180 \
    -o "$MODEL_PATH" \
    https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx
fi

cd "$PROJECT_DIR/backend"
./venv/bin/pip install -q -r requirements.txt
echo "[2/6] 后端依赖就绪"

cd "$PROJECT_DIR/frontend"
npm ci --no-audit --no-fund
npm run build

# 新哈希资源先落盘，再切换 index.html；旧 chunk 保留 14 天，
# 避免仍停留在旧版本的页面在懒加载时拿到 404。
install -d "$WEB_ROOT" "$WEB_ROOT/assets"
cp -a dist/assets/. "$WEB_ROOT/assets/"
find dist -mindepth 1 -maxdepth 1 ! -name assets ! -name index.html \
  -exec cp -a {} "$WEB_ROOT/" \;
cp dist/index.html "$WEB_ROOT/index.html.tmp"
mv -f "$WEB_ROOT/index.html.tmp" "$WEB_ROOT/index.html"
find "$WEB_ROOT/assets" -type f -mtime +14 -delete
echo "[3/6] 前端已发布到 $WEB_ROOT"

# 源站 Nginx 不在仓库部署范围内，默认 1M 会拦截移动端约 1MB 的图片上传。
# 写入独立的 conf.d 片段，幂等同步为与香港边缘代理一致的上传上限。
ensure_nginx_upload_limit() {
  local snippet="/etc/nginx/conf.d/veyaship-upload-limit.conf"
  local desired
  desired=$'# VeyaShip upload limit: aligned with edge proxy and CSV uploads.\nclient_max_body_size 50m;\n'

  if [ ! -d /etc/nginx/conf.d ] || ! command -v nginx >/dev/null 2>&1; then
    echo "[nginx] 未检测到宿主机 Nginx，跳过上传限制同步"
    return 0
  fi

  if [ -f "$snippet" ] && [ "$(cat "$snippet")" = "$desired" ]; then
    echo "[nginx] 上传大小限制已是 50m"
    return 0
  fi

  local backup="${snippet}.bak"
  rm -f "$backup"
  if [ -f "$snippet" ]; then
    cp -a "$snippet" "$backup"
  fi
  printf '%s' "$desired" > "${snippet}.tmp"
  mv -f "${snippet}.tmp" "$snippet"

  # 配置校验失败时立刻恢复旧文件，避免一次发布破坏宿主机反向代理。
  if ! nginx -t; then
    if [ -f "$backup" ]; then
      mv -f "$backup" "$snippet"
    else
      rm -f "$snippet"
    fi
    nginx -t
    echo "[nginx] 上传限制配置校验失败，已恢复原配置"
    return 1
  fi

  systemctl reload nginx
  rm -f "$backup"
  echo "[nginx] 已应用 50m 上传大小限制并重载"
}

ensure_nginx_upload_limit

# 145MB 的 APK 不再经过跨境边缘缓存回源；官网下载入口由源站 302 到
# Expo 构建产物 CDN，避免手机端因边缘缓存回源超时下载到不完整 APK。
ensure_nginx_apk_redirect() {
  local conf="/etc/nginx/sites-enabled/veyaship.conf"
  local marker="VEYASHIP_APK_REDIRECT_24"
  local desired_url="https://expo.dev/artifacts/eas/Zz7uJz08_Q2VmFbiFbbSy7oJQkhfqGdoFjZnEPk4Dyw.apk"

  if [ ! -f "$conf" ] || ! command -v nginx >/dev/null 2>&1; then
    echo "[nginx] 未检测到站点配置或 Nginx，跳过 APK 下载跳转同步"
    return 0
  fi

  # 备份放 /tmp，避免 sites-enabled 的通配 include 把备份当成重复站点加载。
  local backup="/tmp/veyaship.conf.apk-backup"
  cp -a "$conf" "$backup"
  python3 - "$conf" "$marker" "$desired_url" <<'PY'
import re
import sys
from pathlib import Path

path = Path(sys.argv[1])
marker = sys.argv[2]
url = sys.argv[3]
text = path.read_text()
snippet = (
    f"    # {marker}\n"
    "    location = /downloads/veyaship-1.0.0-24.apk {\n"
    '        add_header Cache-Control "no-cache, must-revalidate";\n'
    f"        return 302 {url};\n"
    "    }\n"
)
pattern = re.compile(
    rf"    # {re.escape(marker)}\n"
    r"    location = /downloads/veyaship-1\.0\.0-24\.apk \{\n"
    r"(?:        .*\n)*?"
    r"    \}\n"
)
if pattern.search(text):
    text = pattern.sub(snippet, text)
else:
    text = text.replace("    location / {", snippet + "    location / {")
path.write_text(text)
PY

  if ! nginx -t; then
    mv -f "$backup" "$conf"
    nginx -t
    echo "[nginx] APK 下载跳转配置校验失败，已恢复原配置"
    return 1
  fi
  systemctl reload nginx
  rm -f "$backup"
  echo "[nginx] 已同步 APK 下载跳转并重载"
}

ensure_nginx_apk_redirect

# 迁移失败必须阻断发布，不能再 stamp head 掩盖 schema 漂移。
cd "$PROJECT_DIR/backend"
EXPECTED_HEAD="$(tr -d '\r\n' < "$PROJECT_DIR/backend/migrations/EXPECTED_HEAD")"
if [ -z "$EXPECTED_HEAD" ]; then
  echo "缺少 migrations/EXPECTED_HEAD，终止部署"
  exit 1
fi
CURRENT_OUTPUT="$(./venv/bin/alembic current 2>/dev/null || true)"
if ! printf '%s\n' "$CURRENT_OUTPUT" | grep -Eq '[0-9]{3}_'; then
  HAS_BASELINE=$(
    ./venv/bin/python "$PROJECT_DIR/deploy/veyaship/check_schema_baseline.py"
  )
  if [ "$HAS_BASELINE" = "1" ]; then
    echo "检测到已有生产表但缺少 Alembic 版本，基线标记到 021"
    ./venv/bin/alembic stamp 021_marketing_video_projects
  fi
fi
echo "当前 Alembic heads："
./venv/bin/alembic heads
echo "当前数据库 revision："
./venv/bin/alembic current || true
# 生产历史目录可能存在未跟踪迁移文件，显式升级当前正式 head，
# 避免残留分支让 `upgrade head` 因多 head 中止。
./venv/bin/alembic upgrade "$EXPECTED_HEAD"
# 历史服务器可能存在多条 version 记录；迁移已成功后用事务收敛为唯一正式版本。
EXPECTED_HEAD="$EXPECTED_HEAD" ./venv/bin/python - <<'PY'
import asyncio
import os

import asyncpg

from app.core.config import settings


async def normalize_version() -> None:
    expected_head = os.environ["EXPECTED_HEAD"].strip()
    if not expected_head:
        raise RuntimeError("EXPECTED_HEAD 不能为空")
    dsn = settings.DB_URL.replace("postgresql+asyncpg://", "postgresql://", 1)
    connection = await asyncpg.connect(dsn)
    try:
        async with connection.transaction():
            await connection.execute("DELETE FROM alembic_version")
            await connection.execute(
                "INSERT INTO alembic_version(version_num) VALUES($1)",
                expected_head,
            )
    finally:
        await connection.close()


asyncio.run(normalize_version())
PY
if ! ./venv/bin/alembic current | grep -Fq "$EXPECTED_HEAD"; then
  echo "数据库 revision 未达到 EXPECTED_HEAD=$EXPECTED_HEAD，终止部署"
  exit 1
fi
echo "[4/6] 数据库迁移已到 head"

# 正式政策语料按来源和版本幂等导入。
# Embedding/Qdrant 不可用时，脚本会降级为 PostgreSQL 文本检索，不阻断主站发布。
POLICY_INGEST_LOG="/tmp/veyaship-policy-ingest.log"
if timeout 300s ./venv/bin/python -m scripts.ingest_policy_corpus \
  > "$POLICY_INGEST_LOG" 2>&1; then
  echo "[5/6] 正式政策语料已同步"
else
  echo "[5/6] 政策语料导入失败，主站继续发布；日志：$POLICY_INGEST_LOG"
fi

systemctl restart "$SERVICE_NAME"
for attempt in $(seq 1 12); do
  sleep 10
  if curl -sf http://localhost:8000/health > /dev/null 2>&1; then
    echo "[6/6] 后端健康检查通过"
    echo "===== 部署完成 ====="
    exit 0
  fi
  echo "[6/6] 等待后端就绪... $((attempt * 10))s"
done

echo "后端 120s 内未就绪，部署失败"
exit 1
