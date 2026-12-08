#!/usr/bin/env python3
"""Verify the JA/Story RAM captures with Volatility 3 and write instructor excerpts.

Run after extracting student-branches-evidence.zip or from the repository root.
Set VOL3 to the path of the Volatility 3 executable when it is not on PATH.
"""

import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
JA = ROOT / "theme-packs/JA-challenges"
STORY = ROOT / "theme-packs/STORY-challenges"
OUT = ROOT / "themes/student-branches/instructor-evidence"
OUT.mkdir(parents=True, exist_ok=True)
VOL3 = os.environ.get("VOL3", "vol")
SYMBOLS = JA / "symbols"


def run(image, plugin, *args, expected=()):
    command = [VOL3, "-q", "-f", str(image), "-s", str(SYMBOLS), plugin, *args]
    with tempfile.TemporaryDirectory() as directory:
        result = subprocess.run(command, cwd=directory, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                check=True)
        output = result.stdout
        for needle in expected:
            if needle not in output:
                raise AssertionError(f"{plugin} on {image.name} is missing {needle!r}")
        dumped = list(Path(directory).glob("inode_*.dmp"))
        recovered = dumped[0].read_text() if dumped else ""
    return "$ " + " ".join(command) + "\n" + output + (
        "\nRecovered file:\n" + recovered if recovered else ""
    )


def report(name, image, cases):
    parts = [f"Verified Volatility 3 output for {image.name}\n"
             "Captured OS: Debian GNU/Linux 11 x86-64, kernel 5.10.0-46-cloud-amd64.\n"
             "The command output below comes from the actual memory capture.\n"]
    for plugin, args, expected in cases:
        parts.append(run(image, plugin, *args, expected=expected))
    (OUT / name).write_text("\n".join(parts))
    print("Verified", name)


JA_IMAGE = JA / "ja-memory.elf"
STORY_IMAGE = STORY / "story-memory.elf"
report("volatility-01.txt", JA_IMAGE, [
    ("linux.pslist.PsList", (), ("winter-sync", "doom-update", "715")),
])
report("volatility-02.txt", JA_IMAGE, [
    ("linux.pslist.PsList", (), ("doom-update", "715")),
    ("linux.sockstat.Sockstat", (), ("doom-update", "198.51.100.73", "8443")),
])
report("volatility-03.txt", JA_IMAGE, [
    ("linux.pstree.PsTree", (), ("giftledger", "mistletoe-cmd")),
    ("linux.psaux.PsAux", (), ("mistletoe-cmd", "EncodedCommand")),
])
report("volatility-04.txt", JA_IMAGE, [
    ("linux.malware.malfind.Malfind", ("--pid", "689"), ("ribbon", "46 4c 41 47")),
])
report("volatility-05.txt", JA_IMAGE, [
    ("linux.lsof.Lsof", ("--pid", "690"), ("STAR-TRUCE-42.txt",)),
    ("linux.pagecache.InodePages", ("--find", "/home/lab/doomwinter/STAR-TRUCE-42.txt", "--dump"), ("inode_",)),
])
report("story-10-process.txt", STORY_IMAGE, [
    ("linux.pslist.PsList", (), ("star-lift", "732")),
    ("linux.sockstat.Sockstat", (), ("star-lift", "203.0.113.101", "8443")),
])
report("story-11-injection.txt", STORY_IMAGE, [
    ("linux.malware.malfind.Malfind", ("--pid", "732"), ("star-lift", "46 4c 41 47")),
])
report("story-12-channel.txt", STORY_IMAGE, [
    ("linux.lsof.Lsof", ("--pid", "732"), ("THRONE-CHANNEL.txt",)),
    ("linux.pagecache.InodePages", ("--find", "/home/lab/doomwinter/THRONE-CHANNEL.txt", "--dump"), ("inode_",)),
])

for name, flag in (("volatility-05.txt", "FLAG{STAR_TRUCE_42}"),
                   ("story-12-channel.txt", "FLAG{THRONE_CHANNEL}")):
    if flag not in (OUT / name).read_text():
        raise AssertionError(f"{name} did not recover {flag}")
