#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Create and verify reproducible MoonVoice XPI/source release archives."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import stat
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

RUNTIME_FILES = [
    "COPYING",
    "THIRD-PARTY-NOTICES.txt",
    "install.rdf",
    "defaults/preferences/moonvoice.js",
    "chrome.manifest",
    "chrome/content/locale.js",
    "chrome/content/log.js",
    "chrome/content/log.xul",
    "chrome/content/edge-tts.js",
    "chrome/content/moonvoice.js",
    "chrome/content/overlay.xul",
    "chrome/content/popup-preferences.js",
    "chrome/content/voices.js",
    "chrome/skin/log.css",
    "chrome/skin/moonvoice-16.png",
    "chrome/skin/moonvoice-24.png",
    "chrome/skin/moonvoice-32.png",
    "chrome/skin/moonvoice-48.png",
    "chrome/skin/moonvoice-64.png",
    "chrome/skin/overlay.css",
    "licenses/LGPL-3.0.txt",
    "licenses/MPL-2.0.txt",
]
RUNTIME_DIRS = [
    "chrome/",
    "chrome/content/",
    "chrome/skin/",
    "defaults/",
    "defaults/preferences/",
    "licenses/",
]
SOURCE_EXCLUDES = {".git", ".pytest_cache", "__pycache__", "dist"}
ZIP_TIME = (1980, 1, 1, 0, 0, 0)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_zip_file(archive: zipfile.ZipFile, path: Path, arcname: str) -> None:
    info = zipfile.ZipInfo(arcname, ZIP_TIME)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    mode = stat.S_IFREG | (path.stat().st_mode & 0o777)
    info.external_attr = mode << 16
    archive.writestr(info, path.read_bytes())


def write_zip_dir(archive: zipfile.ZipFile, arcname: str) -> None:
    info = zipfile.ZipInfo(arcname, ZIP_TIME)
    info.compress_type = zipfile.ZIP_STORED
    info.create_system = 3
    info.external_attr = (0o40755 << 16) | 0x10
    archive.writestr(info, b"")


def source_files(root: Path):
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(root)
        if any(part in SOURCE_EXCLUDES for part in rel.parts):
            continue
        if path.suffix in {".pyc", ".pyo"}:
            continue
        yield path, rel.as_posix()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    root = args.root.resolve()
    dist = root / "dist"
    dist.mkdir(exist_ok=True)

    manifest = root / "install.rdf"
    ET.parse(str(manifest))
    manifest_text = manifest.read_text(encoding="utf-8")
    match = re.search(r"<em:version>([^<]+)</em:version>", manifest_text)
    if not match:
        raise SystemExit("Could not read em:version from install.rdf")
    version = match.group(1)
    core = (root / "chrome/content/moonvoice.js").read_text(encoding="utf-8")
    core_version = re.search(r'VERSION:\s*"([^"]+)"', core)
    if not core_version or core_version.group(1) != version:
        raise SystemExit("install.rdf and MoonVoice.VERSION do not match")
    if "<em:optionsURL>" in manifest_text or "<em:optionsType>" in manifest_text:
        raise SystemExit("Obsolete options-window metadata is still present")
    runtime_text = "\n".join(
        (root / rel).read_text(encoding="utf-8")
        for rel in ("chrome/content/moonvoice.js", "chrome/content/edge-tts.js",
                    "chrome/content/overlay.xul", "chrome/content/locale.js")
    )
    if "tts.webextools.org" in runtime_text:
        raise SystemExit("Obsolete third-party TTS proxy reference remains in runtime files")
    core_text = (root / "chrome/content/moonvoice.js").read_text(encoding="utf-8")
    if "XMLHttpRequest" in core_text or "fetch(" in core_text or "fetchFunction" in core_text:
        raise SystemExit("Obsolete HTTP proxy transport remains in the core controller")
    if (root / "chrome/content/preferences.xul").exists() or (root / "chrome/content/preferences.js").exists():
        raise SystemExit("Obsolete placeholder preferences files are still present")

    voices_text = (root / "chrome/content/voices.js").read_text(encoding="utf-8")
    voices_json = voices_text.split("var MoonVoiceVoices =", 1)[1].strip().rstrip(";").strip()
    voices = json.loads(voices_json)
    voice_ids = [item["shortName"] for item in voices]
    languages = {item["language"] for item in voices}
    if len(voices) != 322 or len(set(voice_ids)) != len(voice_ids) or len(languages) != 76:
        raise SystemExit("Voice catalogue integrity check failed")
    if "en-US-BrianNeural" not in voice_ids:
        raise SystemExit("Expected English Brian voice is missing")

    missing = [rel for rel in RUNTIME_FILES if not (root / rel).is_file()]
    if missing:
        raise SystemExit("Missing runtime files: " + ", ".join(missing))

    xpi = dist / f"MoonVoice-{version}.xpi"
    with zipfile.ZipFile(xpi, "w") as archive:
        for directory in RUNTIME_DIRS:
            write_zip_dir(archive, directory)
        for rel in RUNTIME_FILES:
            write_zip_file(archive, root / rel, rel)
    with zipfile.ZipFile(xpi, "r") as archive:
        bad = archive.testzip()
        if bad:
            raise SystemExit("XPI CRC failure: " + bad)
        names = set(archive.namelist())
        expected = set(RUNTIME_FILES) | set(RUNTIME_DIRS)
        if names != expected:
            raise SystemExit("XPI contains unexpected or missing entries")
        if version.encode("utf-8") not in archive.read("install.rdf"):
            raise SystemExit("Unexpected XPI manifest version")

    source = dist / f"MoonVoice-{version}-source.zip"
    with zipfile.ZipFile(source, "w") as archive:
        for path, rel in source_files(root):
            write_zip_file(archive, path, f"MoonVoice-{version}/{rel}")
    with zipfile.ZipFile(source, "r") as archive:
        bad = archive.testzip()
        if bad:
            raise SystemExit("Source ZIP CRC failure: " + bad)
        names = set(archive.namelist())
        for required in ("README.md", "BUILDING.md", "CREDITS.md", "PRIVACY.md", "build.sh", "tools/build.py", "licenses/LGPL-3.0.txt"):
            if f"MoonVoice-{version}/{required}" not in names:
                raise SystemExit("Source archive missing " + required)
        build_info = archive.getinfo(f"MoonVoice-{version}/build.sh")
        if ((build_info.external_attr >> 16) & 0o111) == 0:
            raise SystemExit("Source archive build.sh is not executable")

    sums = dist / "SHA256SUMS"
    sums.write_text(
        f"{sha256(xpi)}  {xpi.name}\n{sha256(source)}  {source.name}\n",
        encoding="ascii",
    )
    release_notes = root / f"release-notes-{version}.md"
    if not release_notes.is_file():
        raise SystemExit("Missing release notes for " + version + ": " + str(release_notes))

    bundle = dist / f"MoonVoice-{version}.zip"
    with zipfile.ZipFile(bundle, "w") as archive:
        write_zip_file(archive, xpi, xpi.name)
        write_zip_file(archive, source, source.name)
        write_zip_file(archive, root / "README.md", "README.md")
        write_zip_file(archive, release_notes, release_notes.name)
        write_zip_file(archive, sums, "SHA256SUMS")
    with zipfile.ZipFile(bundle, "r") as archive:
        bad = archive.testzip()
        if bad:
            raise SystemExit("Release bundle CRC failure: " + bad)

    print(f"MoonVoice {version} clean build completed")
    print(f"Voice catalogue: {len(voices)} entries / {len(languages)} languages")
    for path in (xpi, source, bundle):
        print(f"{path.name} | {path.stat().st_size} bytes | SHA256 {sha256(path)}")
    print(f"Checksums: {sums}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
