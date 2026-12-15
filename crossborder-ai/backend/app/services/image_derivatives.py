"""素材图片网格缩略图与详情预览图派生服务。"""

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
import os
import threading
import uuid

from PIL import Image, ImageOps

from app.core.config import settings


@dataclass(frozen=True)
class ImageDerivativeSpec:
    """单种派生图的固定尺寸与压缩参数。"""

    max_edge: int
    quality: int
    filename: str


@dataclass(frozen=True)
class ImageDerivativeInfo:
    """派生图生成结果，供调用方记录尺寸和体积。"""

    variant: str
    path: Path
    width: int
    height: int
    file_size: int


# 规格固定为两种，禁止客户端传任意尺寸造成文件数量膨胀。
IMAGE_DERIVATIVE_SPECS: dict[str, ImageDerivativeSpec] = {
    "grid": ImageDerivativeSpec(max_edge=480, quality=78, filename="grid-480.webp"),
    "preview": ImageDerivativeSpec(
        max_edge=1280,
        quality=84,
        filename="preview-1280.webp",
    ),
}


@lru_cache(maxsize=2048)
def _variant_lock(key: str) -> threading.Lock:
    """同一进程内串行生成同一张派生图，减少并发重复解码。"""

    return threading.Lock()


def _storage_root(storage_dir: Path | str | None = None) -> Path:
    """返回并校验素材存储根目录。"""

    return Path(storage_dir or settings.IMAGE_STORAGE_DIR).resolve()


def _normalized_asset_id(asset_id: uuid.UUID | str) -> str:
    """把素材标识统一为 UUID，避免派生路径被任意字符串拼接。"""

    return str(uuid.UUID(str(asset_id)))


def _spec(variant: str) -> ImageDerivativeSpec:
    """读取固定规格，未知规格直接拒绝。"""

    spec = IMAGE_DERIVATIVE_SPECS.get(variant)
    if spec is None:
        raise ValueError(f"不支持的素材派生规格: {variant}")
    return spec


def _derivative_directory(
    asset_id: uuid.UUID | str,
    storage_dir: Path | str | None = None,
) -> Path:
    """返回派生图目录，并确保它始终位于素材存储根目录内。"""

    root = _storage_root(storage_dir)
    asset_key = _normalized_asset_id(asset_id)
    target = (root / "derived" / "images" / asset_key).resolve()
    if root not in target.parents:
        raise ValueError("素材派生图路径无效")
    return target


def derivative_file_path(
    asset_id: uuid.UUID | str,
    variant: str,
    *,
    storage_dir: Path | str | None = None,
) -> Path:
    """按素材 ID 与规格返回稳定派生图路径。"""

    spec = _spec(variant)
    target = (_derivative_directory(asset_id, storage_dir) / spec.filename).resolve()
    root = _storage_root(storage_dir)
    if root not in target.parents:
        raise ValueError("素材派生图路径无效")
    return target


def _load_renderable_image(source_path: Path) -> Image.Image:
    """读取原图并规范为 RGB/RGBA，保留已有透明素材。"""

    with Image.open(source_path) as opened:
        image = ImageOps.exif_transpose(opened)
        has_alpha = image.mode in {"RGBA", "LA"} or (
            image.mode == "P" and "transparency" in image.info
        )
        return image.convert("RGBA" if has_alpha else "RGB")


def _write_variant(
    image: Image.Image,
    *,
    variant: str,
    target: Path,
) -> ImageDerivativeInfo:
    """把已解码图片写成指定规格的 WebP，并原子替换目标文件。"""

    spec = _spec(variant)
    work = image.copy()
    # thumbnail 只缩小不放大，并保持原图宽高比。
    work.thumbnail((spec.max_edge, spec.max_edge), Image.Resampling.LANCZOS)
    target.parent.mkdir(parents=True, exist_ok=True)
    temp_path = target.with_name(f".{target.name}.{uuid.uuid4().hex}.tmp")
    try:
        work.save(
            temp_path,
            format="WEBP",
            quality=spec.quality,
            method=4,
        )
        os.replace(temp_path, target)
    finally:
        if temp_path.exists():
            temp_path.unlink(missing_ok=True)
    return ImageDerivativeInfo(
        variant=variant,
        path=target,
        width=work.width,
        height=work.height,
        file_size=target.stat().st_size,
    )


def generate_image_derivatives(
    asset_id: uuid.UUID | str,
    source_path: Path | str,
    *,
    storage_dir: Path | str | None = None,
) -> dict[str, ImageDerivativeInfo]:
    """一次解码原图并生成网格缩略图和详情预览图。"""

    source = Path(source_path)
    image = _load_renderable_image(source)
    results: dict[str, ImageDerivativeInfo] = {}
    for variant in IMAGE_DERIVATIVE_SPECS:
        target = derivative_file_path(asset_id, variant, storage_dir=storage_dir)
        with _variant_lock(str(target)):
            results[variant] = _write_variant(
                image,
                variant=variant,
                target=target,
            )
    return results


def ensure_image_derivative(
    asset_id: uuid.UUID | str,
    variant: str,
    source_path: Path | str,
    *,
    storage_dir: Path | str | None = None,
) -> Path:
    """确保单个派生图存在；旧素材首次访问时按需补生成。"""

    target = derivative_file_path(asset_id, variant, storage_dir=storage_dir)
    if target.is_file():
        return target
    with _variant_lock(str(target)):
        if target.is_file():
            return target
        image = _load_renderable_image(Path(source_path))
        _write_variant(image, variant=variant, target=target)
    return target


def remove_image_derivatives(
    asset_id: uuid.UUID | str,
    *,
    storage_dir: Path | str | None = None,
) -> None:
    """幂等删除某素材的全部派生图及空目录。"""

    asset_dir = _derivative_directory(asset_id, storage_dir)
    for spec in IMAGE_DERIVATIVE_SPECS.values():
        target = (asset_dir / spec.filename).resolve()
        if asset_dir not in target.parents:
            continue
        target.unlink(missing_ok=True)
    try:
        asset_dir.rmdir()
    except OSError:
        # 目录内还有其他规格或并发临时文件时保持现状，避免误删。
        pass
