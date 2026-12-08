#!/usr/bin/env python3
"""Package the VM-only JA and Story evidence for one Kali extraction."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
PACKS = ROOT / "theme-packs"
SOURCES = (PACKS / "JA-challenges", PACKS / "STORY-challenges")
DESTINATION = PACKS / "student-branches-evidence.zip"

with ZipFile(DESTINATION, "w", compression=ZIP_DEFLATED, compresslevel=6, allowZip64=True) as output:
    names = set()
    for source in SOURCES:
        for path in sorted(source.rglob("*")):
            if not path.is_file():
                continue
            name = path.relative_to(source).as_posix()
            if name in names:
                raise ValueError(f"duplicate evidence filename: {name}")
            names.add(name)
            output.write(path, name)

print(f"Wrote {DESTINATION} with {len(names)} files")
