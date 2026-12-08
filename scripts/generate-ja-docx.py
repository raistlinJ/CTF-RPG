#!/usr/bin/env python3
"""Create the JA and Story instructor challenge sheet from Sample Challenges.docx."""
from __future__ import annotations

import json
import re
import sys
from copy import deepcopy
from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn


ROOT = Path(__file__).resolve().parents[1]
DETAILS = {
    "volatility": [
        ("A parent-child relationship and a process ID identify the answer.", "Run linux.pslist.PsList on the Debian 11 capture; doom-update is a child of winter-sync.", "Volatility 3 2.28.2 or later; Debian 11 symbols", "winter-sync is PID 687; its doom-update child is PID 715."),
        ("The learner joins process and socket results by PID.", "Find doom-update PID 715 in pslist, then read Destination Addr for that PID in sockstat.", "Volatility 3 linux.pslist and linux.sockstat", "The updater's UDP socket points to 198.51.100.73 on port 8443."),
        ("The parent process and UTF-16LE command encoding must both be recognized.", "Use pstree to identify giftledger's mistletoe-cmd child, then Base64-decode its EncodedCommand as UTF-16LE.", "Volatility 3 linux.pstree and linux.psaux; Python Base64 decoder", "The child is PID 717. Its decoded argument is FLAG{IRON_MISTLETOE}."),
        ("The learner selects an anonymous writable and executable region amid process noise.", "Run linux.malware.malfind.Malfind; select ribbon's rwx mapping, skip the 90 90 NOP bytes, and decode the hex preview.", "Volatility 3 linux.malware.malfind; hex decoder", "The ribbon region contains FLAG{RIBBON_INJECT}."),
        ("An open file must be found and recovered from the image's page cache.", "Use linux.lsof.Lsof to find archive-worker's STAR-TRUCE-42.txt path, then linux.pagecache.InodePages --find and --dump.", "Volatility 3 linux.lsof and linux.pagecache.InodePages", "The recovered file reads SEAL=FLAG{STAR_TRUCE_42}."),
    ],
    "wireshark": [
        ("A single DNS query can be read with a basic display filter.", "Open the capture and filter dns; read the query name containing star-relay.", "Wireshark; display filter dns", "The Holiday Star relay query is star-relay.doomstadt.test."),
        ("The answer is an HTTP header in one identified request.", "Filter http; open the /dispatch request and expand its HTTP headers.", "Wireshark; display filter http", "The X-Holiday-Route header is FLAG{SLEIGH_ROUTE_7}."),
        ("The learner must distinguish the production SNI from many staging and test flows.", "Filter tls.handshake.extensions_server_name; compare flows and select the production vault hostname from 10.24.12.8 to 198.51.100.44.", "Wireshark; TLS ClientHello SNI field", "The production SNI is vault.winter.latveria.test."),
        ("The answer spans two current DNS TXT answers among many retired ones.", "Filter dns.txt; select star-key.doomstadt.test and star-key-2.doomstadt.test, then join their part=1 and part=2 data.", "Wireshark; DNS TXT display", "The current parts combine to FLAG{DNS_SNOWSTAR}; old-key answers are retired."),
        ("TCP stream reassembly and request selection are required.", "Filter tcp.port == 80; select the JA-W05 POST connection and use Follow TCP Stream.", "Wireshark; Follow TCP Stream", "The reassembled POST body contains seal=FLAG{PACKET_REASSEMBLED}."),
    ],
    "autopsy": [
        ("One visible root file contains the approved value.", "Add the image as a Disk Image or VM File data source; open NOTICE.TXT in the root directory.", "Autopsy; FAT12 file browser", "NOTICE.TXT contains FLAG{PARCEL_LEDGER_OPEN}; DRAFT.TXT is a decoy."),
        ("The learner must filter a CSV row on two fields.", "Open ROUTES.CSV in Autopsy and select route=AURORA with status=APPROVED.", "Autopsy; text view", "The approved AURORA row contains FLAG{AURORA_MANIFEST}."),
        ("File attributes, not just visible filenames, identify the target.", "Inspect root-file attributes in Autopsy; read VAULT.TXT, marked hidden and system.", "Autopsy; file metadata and text view", "VAULT.TXT contains FLAG{HIDDEN_GIFT_VAULT}."),
        ("The target is a deleted FAT directory entry with an intact data cluster.", "Show deleted files in Autopsy and recover ?OUTE.TXT; ignore OLD.TXT.", "Autopsy; deleted-file view", "The recovered route note contains FLAG{DELETED_SLEIGH_ROUTE}."),
        ("The correct file follows an event/status relationship rather than the newest filename.", "Read TIMELINE.CSV, locate star-restoration with status approved, then open its listed SEAL.TXT.", "Autopsy; FAT12 file browser and text view", "SEAL.TXT contains FLAG{HOLIDAY_STAR_RESTORED}."),
    ],
    "encoding": [
        ("A direct hex-to-ASCII conversion yields the answer.", "Remove spaces, then decode each two-digit hex pair as one ASCII byte.", "Hex decoder or Python bytes.fromhex", "The bytes decode to FLAG{IRON_HOLLY}."),
        ("Two common transforms must be applied in the stated order.", "Base64-decode the ornament line, then apply ROT13 to the resulting text.", "Base64 decoder; ROT13", "The intermediate text begins SYNT{...}; ROT13 yields FLAG{RIBBON_RIBBON}."),
        ("A URL-encoded Base64 payload must be selected among route previews and decoded in order.", "Select the unqualified route= line, percent-decode its value, then Base64-decode the recovered string.", "URL decoder; Base64 decoder", "The approved payload is FLAG{MISTLETOE_RELAY}."),
        ("The live hex bytes must be selected among draft wards before applying XOR.", "Select ward=live, convert its hex to bytes, XOR each byte with 0x2a, then read ASCII.", "Python bytes.fromhex and XOR", "The live XOR result is FLAG{XOR_WINTER_WARD}."),
        ("Three transforms, a live seal selection, and the Strange hidden cache gate are involved.", "Talk to Doctor Strange, Search (32,18), wave, then select seal=final, reverse its payload, Base64-decode, and apply ROT13.", "In-game Search and emoji; reverse; Base64; ROT13", "The final seal resolves to FLAG{THREE_LAYER_STAR}."),
    ],
    "transcript": [
        ("One approved event must be separated from many telemetry IPs.", "Filter JSONL for case JA-T01, event route.commit, approved true; read exit_ip.", "jq or text editor; JSONL filtering", "The approved exit_ip is 203.0.113.77."),
        ("The target record must be selected before its Base64 payload is decoded.", "Filter case JA-T02 and ornament_id ornament-7; Base64-decode payload.", "jq; Base64 decoder", "Rocket's selected ornament yields FLAG{ROCKETS_RED_ORNAMENT}."),
        ("The learner must use case, ledger ID, and the record's encoding field.", "Filter case JA-T03 and ledger_id frost-ledger-38; decode payload as hex ASCII.", "jq; hex decoder", "The decoded ledger value is FLAG{FROST_LEDGER_38}."),
        ("The hidden cache and a committed ticket must both be found.", "Talk to Rocket, Search (8,20), wave, then filter ticket STAR-24 and status committed; convert route_id hyphens to underscores.", "In-game conversation/Search/emoji; jq", "The committed route_id NORTH-GATE-12 becomes FLAG{NORTH_GATE_12}."),
        ("Two encoded records and an approval record must be correlated in order.", "Filter chain truce-final; confirm seal.approve status approved, sort seal.part by ordinal, Base64-decode and join them.", "jq; Base64 decoder", "Part 1 and part 2 join to FLAG{DOOMSTAR_RESTORED}."),
    ],
    "story": [
        ("An approved HTTP flow must be separated from a rehearsal flow.", "Filter /heat/beacon, select X-Case STORY-01 with approved status, and read its destination IP.", "Wireshark; HTTP headers", "The approved beacon reaches 198.51.100.64."),
        ("Two current DNS TXT fields must be joined among retired records.", "Select the two current key.winterstar.test TXT answers and join their data by part number.", "Wireshark; DNS TXT filter", "The joined glass key is FLAG{NORTH_GLASS}."),
        ("A split HTTP request must be reassembled and a header selected.", "Follow the STORY-03 gateway TCP stream and read X-Route-Seal.", "Wireshark; Follow TCP Stream", "The gate seal is FLAG{FROST_PASS_9}."),
        ("One approved CSV row is hidden among drafts and retired routes.", "Open ROUTES.CSV in Autopsy, select NIGHT with approved status, and read its seal.", "Autopsy; FAT12 text view", "The convoy seal is FLAG{NIGHT_MANIFEST}."),
        ("The live dispatch is a deleted FAT entry with intact content.", "Read INDEX.TXT, locate deleted ?ON.TXT, and recover its data cluster.", "Autopsy; deleted-file recovery", "The deleted ION.TXT contains FLAG{ARCHIVE_ION}."),
        ("A conversation and hidden search gate lead to a file identified by attributes.", "Talk to Squirrel Girl, Search (8,18), wave, then read the Hidden and System TUNNEL.TXT file.", "In-game Search and emoji; Autopsy", "TUNNEL.TXT contains FLAG{TUNNEL_VECTOR}."),
        ("The live row must be selected before two ordered decodings.", "Select status=live, Base64-decode its payload, then apply ROT13.", "Base64 decoder; ROT13", "The echo resolves to FLAG{ECHO_OF_YULE}."),
        ("The live rune is one of many decoys and needs a byte operation.", "Talk to Strange, select rune=live, convert hex to bytes, then XOR every byte with 0x2a.", "Hex decoder; byte XOR", "The rune reads FLAG{RUNESTONE_42}."),
        ("The hidden rune gate precedes three ordered transforms.", "Search (32,18), wave, select status=final, reverse, Base64-decode, and apply ROT13.", "In-game Search and emoji; reverse; Base64; ROT13", "The orbital route is FLAG{ORBITAL_ROUTE}."),
        ("Process and socket tables must be joined by PID.", "Talk to Rocket, then match star-lift between linux.pslist.PsList and linux.sockstat.Sockstat.", "Volatility 3 2.28.2 or later; Debian 11 symbols", "star-lift is PID 732 and has a UDP socket to 203.0.113.101:8443."),
        ("The relevant anonymous rwx mapping must be selected amid another suspicious process.", "Run linux.malware.malfind.Malfind; select star-lift, skip 90 90, and decode the remaining hex.", "Volatility 3 linux.malware.malfind; hex decoder", "The star-lift mapping contains FLAG{ICE_DREAM}."),
        ("An open file is identified and recovered from the captured page cache.", "Find THRONE-CHANNEL.txt in linux.lsof.Lsof, then recover it with linux.pagecache.InodePages --find and --dump.", "Volatility 3 linux.lsof and linux.pagecache.InodePages", "The recovered file reads SEAL=FLAG{THRONE_CHANNEL}."),
        ("An approved event must be distinguished from other agent IPs.", "Filter STORY-13 relay.commit with approved=true, then read exit_ip.", "jq or JSONL-aware editor", "The approved exit is 203.0.113.211."),
        ("A specific accepted record must be selected before hex decoding.", "Talk to the Silver Surfer, select STORY-14 seal.audit for WARMTH-7 with accepted status, and decode hex-ascii.", "jq; hex decoder", "The accepted override is FLAG{WARMTH_OVERRIDE}."),
        ("The hidden Star sigil, approval record, and three ordered parts form the boss proof.", "Search (31,18), wave, confirm truce-final approval, Base64-decode its three parts, and join by ordinal.", "In-game Search and emoji; jq; Base64 decoder", "The final chain reads FLAG{WINTER_STAR_REBORN}; Doom is defeated and the ten-second ending plays."),
    ],
}

# Commands assume the student is working in /home/kali/Desktop/Challenges/JA.
# Keep these separate from the short difficulty rationale above.
HOW = {
    "volatility": [
        "From the JA folder, run vol -q -f {file} -s symbols linux.pslist.PsList | grep -E 'winter-sync|doom-update'. Read doom-update's PID and confirm its PPID equals winter-sync's PID.",
        "Run vol -q -f {file} -s symbols linux.sockstat.Sockstat | grep 'doom-update'. Confirm PID 715, then read Destination Addr (198.51.100.73), not Source Addr.",
        "Run vol -q -f {file} -s symbols linux.pstree.PsTree and find giftledger's mistletoe-cmd child. Then run vol -q -f {file} -s symbols linux.psaux.PsAux | grep mistletoe-cmd; copy the Base64 token and run python3 -c 'import base64; print(base64.b64decode(\"TOKEN\").decode(\"utf-16le\"))'.",
        "Run vol -q -f {file} -s symbols linux.malware.malfind.Malfind. In ribbon's rwx mapping, copy hex bytes after 90 90 through 7d; run python3 -c 'print(bytes.fromhex(\"HEX\").decode())'.",
        "Run vol -q -f {file} -s symbols linux.lsof.Lsof | grep STAR-TRUCE to get the full path. Run mkdir -p recovered, then vol -q -o recovered -f {file} -s symbols linux.pagecache.InodePages --find /home/lab/doomwinter/STAR-TRUCE-42.txt --dump. Read recovered/inode_*.dmp for SEAL=.",
    ],
    "wireshark": [
        "Run tshark -r {file} -Y 'dns.flags.response == 0' -T fields -e dns.qry.name; select the star-relay query, not health or backup names.",
        "Run tshark -r {file} -Y 'http.request.uri == \"/dispatch\"' -V; inspect the X-Holiday-Route header in that request.",
        "Run tshark -r {file} -Y tls.handshake.extensions_server_name -T fields -e ip.src -e ip.dst -e tls.handshake.extensions_server_name; use the production flow from 10.24.12.8 to 198.51.100.44.",
        "Run tshark -r {file} -Y dns.txt -T fields -e dns.qry.name -e dns.txt; join data in part order from the two current star-key names.",
        "In Wireshark filter http.request.uri == \"/star/restore\"; select X-Case JA-W05, right-click Follow → TCP Stream, then read seal= in the reassembled POST body.",
    ],
    "autopsy": [
        "In Autopsy create a case, choose Add Data Source → Disk Image or VM File, and open {file}. Under Data Sources, open root/NOTICE.TXT and read its approved seal.",
        "In Autopsy add {file} as a Disk Image or VM File, open root/ROUTES.CSV in Text view, then find the AURORA row whose status is APPROVED.",
        "In Autopsy add {file}, inspect root-file metadata for Hidden and System attributes, then open VAULT.TXT in Text view.",
        "In Autopsy add {file}, show deleted entries under Data Sources, find ?OUTE.TXT, and read its recovered Text view; compare OLD.TXT only to reject it.",
        "In Autopsy add {file}, open TIMELINE.CSV in Text view, find star-restoration with status approved, then open the file named in its file column.",
    ],
    "encoding": [
        "Run tail -1 {file} | xxd -r -p; xxd converts each hex pair in the final line to ASCII.",
        "Run tail -1 {file} | base64 -d | tr 'A-Za-z' 'N-ZA-Mn-za-m'; the first command decodes Base64 and tr applies ROT13.",
        "Run sed -n 's/^route=//p' {file} to isolate the approved value. Pipe it to python3 -c 'import sys,base64,urllib.parse; print(base64.b64decode(urllib.parse.unquote(sys.stdin.read())).decode())'.",
        "Run sed -n 's/^ward=live; bytes=//p' {file} | python3 -c 'import sys; print(bytes(b ^ 0x2a for b in bytes.fromhex(sys.stdin.read())).decode())'.",
        "After Strange's Search and wave gate, run sed -n 's/^seal=final; payload=//p' {file} | python3 -c 'import sys,base64,codecs; s=sys.stdin.read().strip(); print(codecs.decode(base64.b64decode(s[::-1]).decode(),\"rot_13\"))'.",
    ],
    "transcript": [
        "Run jq -r 'select(.case==\"JA-T01\" and .event==\"route.commit\" and .approved==true) | .exit_ip' {file}; use exit_ip from the one approved record.",
        "Run jq -r 'select(.case==\"JA-T02\" and .ornament_id==\"ornament-7\") | .payload' {file} | base64 -d; ignore ornament-6.",
        "Run jq -r 'select(.case==\"JA-T03\" and .ledger_id==\"frost-ledger-38\") | .payload' {file} | xxd -r -p; the payload is hex ASCII.",
        "After Rocket's Search and wave gate, run jq -r 'select(.ticket==\"STAR-24\" and .status==\"committed\") | .route_id' {file}; replace its hyphens with underscores.",
        "Run jq -r 'select(.chain==\"truce-final\" and .event==\"seal.part\") | [.ordinal,.payload] | @tsv' {file} | sort -n; Base64-decode each payload, then join ordinal 1 before 2.",
    ],
    "story": [
        "Run tshark -r {file} -Y 'http.request.uri == \"/heat/beacon\"' -V. Find X-Case STORY-01 with X-Status approved, then read that packet's destination IPv4 address.",
        "Run tshark -r {file} -Y dns.txt -T fields -e dns.qry.name -e dns.txt; join data from status=current part=1 and part=2 for the two key.winterstar.test names.",
        "In Wireshark filter http.request.uri == \"/gateway/open\"; select X-Case STORY-03, right-click Follow → TCP Stream, and read X-Route-Seal in the reassembled headers.",
        "In Autopsy add {file} as a Disk Image or VM File, open root/ROUTES.CSV in Text view, and find the NIGHT row with status approved.",
        "In Autopsy add {file}, read root/INDEX.TXT, show deleted entries, and open ?ON.TXT's recovered text; the current= field is the answer.",
        "After talking to Squirrel Girl, Search (8,18) and wave. In Autopsy add {file}, find TUNNEL.TXT by its Hidden and System attributes, then read current=.",
        "Run sed -n 's/^status=live;payload=//p' {file} | base64 -d | tr 'A-Za-z' 'N-ZA-Mn-za-m'; this selects only the live ward.",
        "Run sed -n 's/^rune=live;bytes=//p' {file} | python3 -c 'import sys; print(bytes(b ^ 0x2a for b in bytes.fromhex(sys.stdin.read())).decode())'.",
        "After Strange's Search at (32,18) and a wave, run sed -n 's/^status=final;payload=//p' {file} | python3 -c 'import sys,base64,codecs; s=sys.stdin.read().strip(); print(codecs.decode(base64.b64decode(s[::-1]).decode(),\"rot_13\"))'.",
        "Run vol -q -f {file} -s symbols linux.pslist.PsList | grep star-lift, then vol -q -f {file} -s symbols linux.sockstat.Sockstat | grep star-lift. Match PID 732 and its destination 203.0.113.101:8443.",
        "Run vol -q -f {file} -s symbols linux.malware.malfind.Malfind. Select star-lift's rwx Anonymous Mapping; skip 90 90 and hex-decode the bytes beginning 46 4c 41 47 through 7d.",
        "Run vol -q -f {file} -s symbols linux.lsof.Lsof | grep THRONE-CHANNEL. Then run mkdir -p recovered and vol -q -o recovered -f {file} -s symbols linux.pagecache.InodePages --find /home/lab/doomwinter/THRONE-CHANNEL.txt --dump. Read the recovered inode_*.dmp file's SEAL line.",
        "Run jq -r 'select(.case==\"STORY-13\" and .event==\"relay.commit\" and .approved==true) | .exit_ip' {file}; reject the unapproved candidate.",
        "Run jq -r 'select(.case==\"STORY-14\" and .seal_id==\"WARMTH-7\" and .status==\"accepted\") | .payload' {file} | xxd -r -p.",
        "After the Surfer's Search at (31,18) and a wave, run jq -r 'select(.case==\"STORY-15\" and .chain==\"truce-final\" and .event==\"seal.part\") | [.ordinal,.payload] | @tsv' {file} | sort -n; Base64-decode and join all three parts.",
    ],
}


def clone(template, text: str, keep_next: bool = False):
    node = deepcopy(template._p)
    runs = node.xpath("./w:r")
    if not runs:
        raise ValueError("Reference paragraph has no editable run")
    first = True
    for run in runs:
        for part in run.xpath("./w:t"):
            part.text = text if first else ""
            first = False
    if not first and keep_next:
        ppr = node.find(qn("w:pPr"))
        if ppr is None:
            ppr = OxmlElement("w:pPr")
            node.insert(0, ppr)
        keep = OxmlElement("w:keepNext")
        ppr.append(keep)
    return node


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: generate-ja-docx.py SAMPLE.docx OUTPUT.docx")
    sample, output = map(Path, sys.argv[1:])
    challenges = json.loads((ROOT / "themes/student-branches/content.json").read_text())
    assert len(challenges) == 40
    doc = Document(sample)
    patterns = list(doc.paragraphs)
    assert len(patterns) >= 15
    for para in list(doc.paragraphs):
        para._p.getparent().remove(para._p)
    body = doc._body._body
    for challenge in challenges:
        category = "story" if challenge["id"].startswith("story-") else challenge["id"].split("-")[1]
        index = int(challenge["id"].split("-")[-1])
        rationale, how, tools, solution = DETAILS[category][index - 1]
        statement = challenge["text"].split("\n\n", 1)[0]
        statement = re.sub(r"[`*]", "", statement)
        evidence_path = re.search(r"`(/home/kali/Desktop/Challenges/JA/[^`]+)`", challenge["text"])
        assert evidence_path, challenge["id"]
        filename = Path(evidence_path.group(1)).name
        how = HOW[category][index - 1].replace("{file}", filename)
        question = f"{challenge['object'].split(' · ', 1)[-1]}. {statement} Analyze {filename} at /home/kali/Desktop/Challenges/JA/{filename}."
        if category == "volatility" or (category == "story" and index in {10, 11, 12}):
            question += " Captured OS: Debian GNU/Linux 11 (Bullseye), x86-64; kernel 5.10.0-46-cloud-amd64."
            how = "On Kali, first run cd /home/kali/Desktop/Challenges/JA. The bundled symbols are in ./symbols. " + how
        hint_lines = [
            f"Hint {number} ({'free' if hint['cost'] == 0 else str(hint['cost']) + (' point' if hint['cost'] == 1 else ' points')}): {hint['text']}"
            for number, hint in enumerate(challenge["hints"], 1)
        ]
        assert len(hint_lines) == 2
        if challenge["rewards"]["keys"]:
            key = challenge["rewards"]["keys"][0]
            solution += f" Solving this challenge earns the {key} key."
        fields = [
            (patterns[0], question),
            (patterns[1], f"Points: {challenge['points']}. Answer: {challenge['flags'][0]}"),
            (patterns[2], f"Difficulty: {('Medium' if challenge['points'] == 3 else 'Medium-Hard' if challenge['points'] == 5 else 'Hard') if category == 'story' else ['Easy', 'Easy-Medium', 'Medium', 'Medium-Hard', 'Hard'][index - 1]}"),
            (patterns[3], f"Why this difficulty: {rationale}"),
            (patterns[3], f"How to reach the solution: {how}"),
            (patterns[5], f"Tools used: {tools}"),
            (patterns[3], hint_lines[0]),
            (patterns[3], hint_lines[1]),
            (patterns[6], "Solution"),
            (patterns[7], f"* {solution}"),
        ]
        for n, (pattern, value) in enumerate(fields):
            node = clone(pattern, value, keep_next=n < len(fields) - 1)
            body.insert(len(body) - 1, node)
    output.parent.mkdir(parents=True, exist_ok=True)
    doc.save(output)
    print(f"Created {output} with {len(challenges)} instructor entries")


if __name__ == "__main__":
    main()
