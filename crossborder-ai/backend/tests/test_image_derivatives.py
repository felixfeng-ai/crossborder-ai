"""素材派生图生成测试。"""

from pathlib import Path
from uuid import uuid4

from PIL import Image

from app.services.image_derivatives import (
    generate_image_derivatives,
    remove_image_derivatives,
)


def _write_image(
    path: Path,
    *,
    size: tuple[int, int],
    mode: str = "RGB",
) -> Path:
    """写入测试源图，透明模式额外绘制一块透明区域。"""

    image = Image.new(mode, size, (180, 120, 80, 255) if mode == "RGBA" else (180, 120, 80))
    if mode == "RGBA":
        image.paste((0, 0, 0, 0), (0, 0, size[0] // 2, size[1]))
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="PNG")
    return path


def test_generate_derivatives_downscales_grid_and_preview(tmp_path: Path):
    """大图生成固定规格的 WebP，网格图明显小于详情预览图。"""

    source = _write_image(tmp_path / "source.png", size=(1600, 900))
    asset_id = uuid4()

    results = generate_image_derivatives(
        asset_id,
        source,
        storage_dir=tmp_path,
    )

    assert (results["grid"].width, results["grid"].height) == (480, 270)
    assert (results["preview"].width, results["preview"].height) == (1280, 720)
    assert results["grid"].path.is_file()
    assert results["preview"].path.is_file()
    assert results["grid"].file_size < results["preview"].file_size
    with Image.open(results["grid"].path) as image:
        assert image.format == "WEBP"


def test_generate_derivatives_does_not_upscale_small_images(tmp_path: Path):
    """小图保持原始尺寸，不为了规格表人为放大。"""

    source = _write_image(tmp_path / "small.png", size=(300, 200))

    results = generate_image_derivatives(
        uuid4(),
        source,
        storage_dir=tmp_path,
    )

    assert (results["grid"].width, results["grid"].height) == (300, 200)
    assert (results["preview"].width, results["preview"].height) == (300, 200)


def test_generate_derivatives_preserves_transparency(tmp_path: Path):
    """透明商品图转为 WebP 后仍保留透明通道。"""

    source = _write_image(
        tmp_path / "transparent.png",
        size=(1000, 600),
        mode="RGBA",
    )

    results = generate_image_derivatives(
        uuid4(),
        source,
        storage_dir=tmp_path,
    )

    with Image.open(results["grid"].path) as image:
        assert image.mode == "RGBA"
        assert image.getchannel("A").getextrema()[0] == 0


def test_remove_derivatives_removes_asset_directory(tmp_path: Path):
    """删除素材时派生目录可以被幂等清理。"""

    source = _write_image(tmp_path / "source.png", size=(800, 600))
    asset_id = uuid4()
    results = generate_image_derivatives(
        asset_id,
        source,
        storage_dir=tmp_path,
    )
    asset_dir = results["grid"].path.parent

    remove_image_derivatives(asset_id, storage_dir=tmp_path)
    remove_image_derivatives(asset_id, storage_dir=tmp_path)

    assert not asset_dir.exists()
