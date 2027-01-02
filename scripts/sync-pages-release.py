#!/usr/bin/env python3
"""Synchronize gh-pages/release.json and static fallback values in gh-pages/index.html
from a published GitHub Release JSON payload produced by:
    gh release view <tag> --json tagName,url,publishedAt,assets
"""

from __future__ import annotations

import argparse
import html
import json
import pathlib
import re
import sys

SERVER_ASSET_NAMES = (
    "patient-adt-manual-server.zip",
    "patient-adt-server.exe",
    "patient-adt-seed.exe",
    "setup-server.ps1",
    "install-server-service.ps1",
    "uninstall-server-service.ps1",
)


def format_size(size_bytes: int) -> str:
    if not isinstance(size_bytes, int) or size_bytes <= 0:
        return ""
    mb = size_bytes / (1024 * 1024)
    if mb >= 1:
        return f"{mb:.1f} MB"
    return f"{round(size_bytes / 1024)} KB"


def normalize_asset(asset: dict) -> dict:
    return {
        "name": asset["name"],
        "size": int(asset["size"]),
        "url": asset["url"],
    }


def find_asset(assets: list[dict], predicate) -> dict | None:
    for asset in assets:
        name = asset.get("name")
        if isinstance(name, str) and predicate(name):
            return asset
    return None


def build_manifest(raw: dict) -> dict:
    tag = str(raw.get("tagName") or "").strip()
    release_url = str(raw.get("url") or "").strip()
    published_at = str(raw.get("publishedAt") or "").strip()
    assets = raw.get("assets") or []

    if not tag:
        raise ValueError("Missing tagName in release JSON")

    client_exe = find_asset(assets, lambda n: bool(re.match(r"^patient-adt_.*setup\.exe$", n, re.I)))
    client_msi = find_asset(assets, lambda n: n.lower().endswith(".msi"))
    primary_client = client_exe or client_msi
    alt_client = client_msi if (client_exe and client_msi) else None
    server_setup = find_asset(assets, lambda n: n.lower() == "patient-adt-server-setup.exe")
    bundle_zip = find_asset(
        assets,
        lambda n: bool(re.match(r"^patient-adt-.*windows-bundle\.zip$", n, re.I)),
    )
    manual_server = find_asset(assets, lambda n: n.lower() == "patient-adt-manual-server.zip")
    checksums = find_asset(assets, lambda n: n.lower().endswith("sha256sums.txt"))

    if not primary_client:
        raise ValueError(f"Client setup installer not found in release {tag}")
    if not server_setup:
        raise ValueError(f"Server setup installer not found in release {tag}")

    server_files = []
    for target in SERVER_ASSET_NAMES:
        matched = find_asset(assets, lambda n, t=target: n.lower() == t)
        if matched:
            server_files.append(normalize_asset(matched))

    return {
        "tag_name": tag,
        "html_url": release_url,
        "published_at": published_at,
        "bundle": normalize_asset(bundle_zip) if bundle_zip else None,
        "manual_server": normalize_asset(manual_server) if manual_server else None,
        "client": normalize_asset(primary_client),
        "client_alt": normalize_asset(alt_client) if alt_client else None,
        "server": normalize_asset(server_setup),
        "checksums": normalize_asset(checksums) if checksums else None,
        "server_files": server_files,
    }


def replace_required(text: str, pattern: str, replacement: str, label: str) -> str:
    new_text, count = re.subn(pattern, replacement, text, count=1, flags=re.S)
    if count != 1:
        raise ValueError(f"Expected exactly 1 match for {label}, found {count}")
    return new_text


def set_tag_href(html_text: str, element_id: str, new_href: str) -> str:
    escaped = html.escape(new_href, quote=True)
    pattern = rf'(<a\b[^>]*\bid="{re.escape(element_id)}"[^>]*\bhref=")[^"]*(")'
    return replace_required(html_text, pattern, rf"\g<1>{escaped}\g<2>", f"href#{element_id}")


def set_tag_inner(html_text: str, tag_name: str, element_id: str, new_inner: str) -> str:
    pattern = rf'(<{tag_name}\b[^>]*\bid="{re.escape(element_id)}"[^>]*>)[\s\S]*?(</{tag_name}\s*>)'
    return replace_required(html_text, pattern, rf"\g<1>{new_inner}\g<2>", f"inner#{element_id}")


def render_meta(tag: str, size_label: str, suffix: str = "") -> str:
    parts = [
        f'الإصدار <bdi dir="ltr">{html.escape(tag)}</bdi>',
        '<bdi dir="ltr">Windows 10/11</bdi>',
    ]
    if size_label:
        parts.append(f'<bdi dir="ltr">{html.escape(size_label)}</bdi>')
    if suffix:
        parts.append(suffix)
    return " · ".join(parts)


def stamp_index_html(html_text: str, manifest: dict) -> str:
    tag = manifest["tag_name"]
    bundle = manifest.get("bundle")
    client = manifest["client"]
    server = manifest["server"]

    hero_primary = bundle or client
    hero_size = format_size(hero_primary["size"])
    client_size = format_size(client["size"])
    server_size = format_size(server["size"])

    html_text = set_tag_href(html_text, "hero-download-btn", hero_primary["url"])
    html_text = set_tag_href(html_text, "server-download-btn", server["url"])
    html_text = set_tag_href(html_text, "client-download-btn", client["url"])

    if manifest["html_url"]:
        html_text = set_tag_href(html_text, "release-page-link", manifest["html_url"])

    if bundle:
        html_text = set_tag_inner(
            html_text,
            "a",
            "hero-download-btn",
            "تحميل الحزمة الكاملة (الخادم + الاستقبال)",
        )
        html_text = set_tag_inner(
            html_text,
            "p",
            "hero-release-note",
            render_meta(tag, hero_size, "ملف مضغوط واحد · يعمل دون إنترنت"),
        )
    else:
        html_text = set_tag_inner(
            html_text,
            "p",
            "hero-release-note",
            render_meta(tag, client_size, "يعمل دون إنترنت"),
        )

    html_text = set_tag_inner(
        html_text,
        "p",
        "release-status",
        f'حمّل الحزمة المضغوطة الكاملة (الإصدار <bdi dir="ltr">{html.escape(tag)}</bdi>) أو اختر الملف المنفصل المناسب لجهازك.',
    )
    html_text = set_tag_inner(html_text, "div", "server-meta", render_meta(tag, server_size))
    html_text = set_tag_inner(html_text, "div", "client-meta", render_meta(tag, client_size))
    html_text = set_tag_inner(
        html_text,
        "a",
        "server-download-btn",
        f'تحميل الخادم فقط (<bdi dir="ltr">{html.escape(server_size)}</bdi>)' if server_size else "تحميل الخادم فقط",
    )
    html_text = set_tag_inner(
        html_text,
        "a",
        "client-download-btn",
        f'تحميل تطبيق الاستقبال فقط (<bdi dir="ltr">{html.escape(client_size)}</bdi>)' if client_size else "تحميل تطبيق الاستقبال فقط",
    )
    html_text = set_tag_inner(html_text, "bdi", "preview-server-version", html.escape(tag))
    html_text = set_tag_inner(html_text, "bdi", "preview-status-version", html.escape(tag))

    return html_text


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release-json", required=True, type=pathlib.Path)
    parser.add_argument("--pages-dir", required=True, type=pathlib.Path)
    args = parser.parse_args()

    raw = json.loads(args.release_json.read_text(encoding="utf-8"))
    manifest = build_manifest(raw)

    release_json_path = args.pages_dir / "release.json"
    release_json_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    index_path = args.pages_dir / "index.html"
    original_html = index_path.read_text(encoding="utf-8")
    updated_html = stamp_index_html(original_html, manifest)
    index_path.write_text(updated_html, encoding="utf-8")

    print(
        f"Synced {manifest['tag_name']} -> {release_json_path} and {index_path}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
