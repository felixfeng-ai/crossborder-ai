"""素材中心缩略图、预览图、权限和删除测试。"""

import io
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest
from PIL import Image

from app.core.config import settings
from app.services import image_derivatives


def _image_bytes(size: tuple[int, int]) -> bytes:
    """生成可校验尺寸的彩色 PNG 测试图。"""

    output = io.BytesIO()
    image = Image.new("RGB", size, (215, 181, 109))
    for x in range(0, size[0], 80):
        for y in range(0, size[1], 80):
            if (x // 80 + y // 80) % 2 == 0:
                image.paste((30, 35, 34), (x, y, min(x + 80, size[0]), min(y + 80, size[1])))
    image.save(output, format="PNG")
    return output.getvalue()


async def _upload(
    client,
    auth_headers: dict,
    *,
    filename: str = "product.png",
    size: tuple[int, int] = (1600, 1200),
):
    return await client.post(
        "/api/v1/images/assets/upload",
        files={"file": (filename, _image_bytes(size), "image/png")},
        headers=auth_headers,
    )


def _path_without_query(url: str) -> str:
    return url.split("?", 1)[0]


@pytest.mark.asyncio
async def test_upload_returns_and_serves_thumbnail_and_preview(
    client,
    auth_headers,
    tmp_path,
    monkeypatch,
):
    """上传响应返回三档地址，网格和详情分别得到对应规格。"""

    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(tmp_path / "images"))
    uploaded = await _upload(client, auth_headers)

    assert uploaded.status_code == 201, uploaded.text
    item = uploaded.json()
    assert _path_without_query(item["image_url"]).endswith(
        f"/images/assets/{item['id']}/file"
    )
    assert _path_without_query(item["thumbnail_url"]).endswith(
        f"/images/assets/{item['id']}/thumbnail"
    )
    assert _path_without_query(item["preview_url"]).endswith(
        f"/images/assets/{item['id']}/preview"
    )

    thumbnail = await client.get(item["thumbnail_url"])
    preview = await client.get(item["preview_url"])

    assert thumbnail.status_code == 200, thumbnail.text
    assert preview.status_code == 200, preview.text
    assert thumbnail.headers["content-type"] == "image/webp"
    assert preview.headers["content-type"] == "image/webp"
    assert "private" in thumbnail.headers["cache-control"]
    assert "max-age=300" in thumbnail.headers["cache-control"]
    with Image.open(io.BytesIO(thumbnail.content)) as image:
        assert image.size == (480, 360)
    with Image.open(io.BytesIO(preview.content)) as image:
        assert image.size == (1280, 960)


@pytest.mark.asyncio
async def test_derivative_endpoints_require_matching_signed_resource(
    client,
    auth_headers,
    tmp_path,
    monkeypatch,
):
    """派生图接口不能匿名访问，也不能把素材一令牌挪给素材二。"""

    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(tmp_path / "images"))
    first = (await _upload(client, auth_headers, filename="first.png")).json()
    second = (await _upload(client, auth_headers, filename="second.png")).json()

    anonymous = await client.get(_path_without_query(first["thumbnail_url"]))
    first_token = parse_qs(urlparse(first["thumbnail_url"]).query)["token"][0]
    swapped = (
        f"{_path_without_query(second['preview_url'])}?token={first_token}"
    )
    mismatch = await client.get(swapped)

    assert anonymous.status_code == 401
    assert mismatch.status_code == 401


@pytest.mark.asyncio
async def test_legacy_asset_thumbnail_is_generated_on_first_request(
    client,
    auth_headers,
    tmp_path,
    monkeypatch,
):
    """已有原图但没有派生文件时，首次访问自动补齐并落盘。"""

    storage_dir = tmp_path / "images"
    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(storage_dir))
    uploaded = (await _upload(client, auth_headers)).json()
    image_derivatives.remove_image_derivatives(
        uploaded["id"],
        storage_dir=storage_dir,
    )

    response = await client.get(uploaded["thumbnail_url"])

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/webp"
    generated = image_derivatives.derivative_file_path(
        uploaded["id"],
        "grid",
        storage_dir=storage_dir,
    )
    assert generated.is_file()


@pytest.mark.asyncio
async def test_derivative_failure_falls_back_to_original_without_cache(
    client,
    auth_headers,
    tmp_path,
    monkeypatch,
):
    """派生失败优先保证卡片可看，且不允许把原图缓存在缩略图地址下。"""

    storage_dir = tmp_path / "images"
    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(storage_dir))
    uploaded = (await _upload(client, auth_headers)).json()
    image_derivatives.remove_image_derivatives(
        uploaded["id"],
        storage_dir=storage_dir,
    )

    def fail_generation(*_args, **_kwargs):
        raise RuntimeError("derivative failed")

    monkeypatch.setattr(
        "app.routers.images.ensure_image_derivative",
        fail_generation,
    )

    response = await client.get(uploaded["thumbnail_url"])

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/webp"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-image-derivative-fallback"] == "1"


@pytest.mark.asyncio
async def test_delete_asset_removes_original_and_derivatives(
    client,
    auth_headers,
    tmp_path,
    monkeypatch,
):
    """素材删除后原图与派生目录都清理，不留下孤儿文件。"""

    storage_dir = tmp_path / "images"
    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(storage_dir))
    uploaded = (await _upload(client, auth_headers)).json()
    grid_path = image_derivatives.derivative_file_path(
        uploaded["id"],
        "grid",
        storage_dir=storage_dir,
    )
    assert grid_path.is_file()

    deleted = await client.delete(
        f"/api/v1/images/assets/{uploaded['id']}",
        headers=auth_headers,
    )

    assert deleted.status_code == 204
    assert not grid_path.parent.exists()
    assert not list(Path(storage_dir).rglob(f"{uploaded['id']}.webp"))
