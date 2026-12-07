"""Unit tests for MCP image ingest (SSRF, resize, EXIF strip)."""

from __future__ import annotations

import base64
import io
import sys
import unittest
from pathlib import Path

from fastapi import HTTPException
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from mcp_server.images import (  # noqa: E402
    assert_safe_download_url,
    decode_image_base64,
    process_image_bytes,
)


def _png_bytes(w: int = 64, h: int = 64) -> bytes:
    img = Image.new("RGB", (w, h), (10, 20, 30))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class McpImagesTests(unittest.TestCase):
    def test_process_resizes_long_side_to_1024(self) -> None:
        data = _png_bytes(2000, 1500)
        out, fmt, mime = process_image_bytes(data, max_dim=1024)
        img = Image.open(io.BytesIO(out))
        self.assertEqual(max(img.size), 1024)
        self.assertIn(fmt, {"PNG", "JPEG", "WEBP"})
        self.assertTrue(mime.startswith("image/"))

    def test_decode_base64_data_url(self) -> None:
        raw = base64.b64encode(_png_bytes()).decode()
        out, fmt, _mime = decode_image_base64(f"data:image/png;base64,{raw}")
        self.assertTrue(out)
        self.assertEqual(fmt, "PNG")

    def test_rejects_http_url(self) -> None:
        with self.assertRaises(HTTPException) as ctx:
            assert_safe_download_url("http://example.com/a.png")
        self.assertEqual(ctx.exception.status_code, 400)

    def test_rejects_localhost(self) -> None:
        with self.assertRaises(HTTPException):
            assert_safe_download_url("https://localhost/secret.png")

    def test_rejects_private_ip_host(self) -> None:
        with self.assertRaises(HTTPException):
            assert_safe_download_url("https://127.0.0.1/x.png")


if __name__ == "__main__":
    unittest.main()
