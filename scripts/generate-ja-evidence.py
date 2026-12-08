#!/usr/bin/env python3
"""Build deterministic, fictional JA forensic evidence with only the standard library."""
from __future__ import annotations

import base64
import codecs
import csv
import io
import json
import random
import socket
import struct
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "theme-packs/JA-challenges"
OUT.mkdir(parents=True, exist_ok=True)


def put(name: str, data: str | bytes) -> None:
    (OUT / name).write_bytes(data.encode() if isinstance(data, str) else data)


def checksum(data: bytes) -> int:
    if len(data) % 2:
        data += b"\0"
    words = struct.unpack("!" + "H" * (len(data) // 2), data)
    total = sum(words)
    while total >> 16:
        total = (total & 0xffff) + (total >> 16)
    return (~total) & 0xffff


def packet(src: str, dst: str, proto: int, payload: bytes, ident: int) -> bytes:
    src_b, dst_b = socket.inet_aton(src), socket.inet_aton(dst)
    ip = bytearray(struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(payload), ident, 0x4000, 64, proto, 0, src_b, dst_b))
    struct.pack_into("!H", ip, 10, checksum(bytes(ip)))
    ethernet = bytes.fromhex("0200241200010200241200020800")
    return ethernet + bytes(ip) + payload


def udp(src: str, dst: str, sport: int, dport: int, body: bytes, ident: int) -> bytes:
    header = struct.pack("!HHHH", sport, dport, 8 + len(body), 0)
    pseudo = socket.inet_aton(src) + socket.inet_aton(dst) + struct.pack("!BBH", 0, 17, len(header) + len(body))
    header = struct.pack("!HHHH", sport, dport, 8 + len(body), checksum(pseudo + header + body))
    return packet(src, dst, 17, header + body, ident)


def tcp(src: str, dst: str, sport: int, dport: int, seq: int, body: bytes, ident: int) -> bytes:
    header = struct.pack("!HHIIHHHH", sport, dport, seq, 1, (5 << 12) | 0x18, 8192, 0, 0)
    pseudo = socket.inet_aton(src) + socket.inet_aton(dst) + struct.pack("!BBH", 0, 6, len(header) + len(body))
    header = struct.pack("!HHIIHHHH", sport, dport, seq, 1, (5 << 12) | 0x18, 8192, checksum(pseudo + header + body), 0)
    return packet(src, dst, 6, header + body, ident)


def qname(name: str) -> bytes:
    return b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\0"


def dns_query(name: str, qtype: int = 1, txid: int = 0x3242) -> bytes:
    return struct.pack("!HHHHHH", txid, 0x0100, 1, 0, 0, 0) + qname(name) + struct.pack("!HH", qtype, 1)


def dns_txt(name: str, value: str, txid: int = 0x3242) -> bytes:
    query = qname(name) + struct.pack("!HH", 16, 1)
    body = bytes([len(value)]) + value.encode()
    answer = b"\xc0\x0c" + struct.pack("!HHIH", 16, 1, 60, len(body)) + body
    return struct.pack("!HHHHHH", txid, 0x8180, 1, 1, 0, 0) + query + answer


def pcap(name: str, frames: list[bytes]) -> None:
    out = bytearray(struct.pack("<IHHIIII", 0xa1b2c3d4, 2, 4, 0, 0, 65535, 1))
    for i, frame in enumerate(frames):
        out += struct.pack("<IIII", 1796476800 + i, i * 1000, len(frame), len(frame)) + frame
    put(name, out)


client, resolver, relay = "10.24.12.8", "10.24.12.1", "198.51.100.44"
pcap("wireshark-01.pcap", [
    udp(client, resolver, 53001, 53, dns_query("cocoa-health.doomstadt.test"), 1),
    udp(client, resolver, 53002, 53, dns_query("star-relay.doomstadt.test", txid=0x3243), 2),
    udp(client, resolver, 53003, 53, dns_query("sleigh-backup.doomstadt.test", txid=0x3244), 3),
] + [udp(f"10.24.12.{9+i}", resolver, 53010+i, 53, dns_query(f"parcel-{i:02}.doomstadt.test", txid=0x4100+i), 10+i) for i in range(12)])
pcap("wireshark-02.pcap", [
    tcp(client, relay, 50101, 80, 1000, b"GET /health HTTP/1.1\r\nHost: relay.doomstadt.test\r\n\r\n", 1),
    tcp(client, relay, 50102, 80, 2000, b"GET /dispatch HTTP/1.1\r\nHost: sleigh.doomstadt.test\r\nX-Holiday-Route: FLAG{SLEIGH_ROUTE_7}\r\n\r\n", 2),
] + [tcp(f"10.24.12.{9+i%8}", f"192.0.2.{30+i%15}", 45000+i, 80 if i%2 else 8080, 3000+i*100, f"GET /parcel/{i:02} HTTP/1.1\r\nHost: parcel-{i%5}.doomstadt.test\r\n\r\n".encode(), 20+i) for i in range(24)])

# TLS ClientHello with one SNI extension. Wireshark can filter by tls.handshake.extensions_server_name.
def tls_hello(host: str) -> bytes:
    server = host.encode()
    sni = struct.pack("!H", 3 + len(server)) + b"\0" + struct.pack("!H", len(server)) + server
    ext = struct.pack("!HH", 0, len(sni)) + sni
    hello = b"\x03\x03" + bytes(range(32)) + b"\0" + struct.pack("!HH", 2, 0x1301) + b"\x01\0" + struct.pack("!H", len(ext)) + ext
    hs = b"\x01" + len(hello).to_bytes(3, "big") + hello
    return b"\x16\x03\x01" + struct.pack("!H", len(hs)) + hs


def background_frame(n: int) -> bytes:
    """An unrelated, valid IP packet with varied endpoint and service fields."""
    source = f"10.24.{12 + n % 4}.{9 + (n*7) % 35}"
    dest = f"{['192.0.2', '198.51.100', '203.0.113'][n % 3]}.{20 + (n*11) % 180}"
    sport = 40000 + n
    if n % 5 == 0:
        return udp(source, resolver, sport, 53, dns_query(f"{['parcel', 'cocoa', 'ornament', 'sleigh'][n % 4]}-{n:03}.doomstadt.test", 1, n + 0x5000), n + 100)
    if n % 5 == 1:
        payload = f"GET /dispatch-preview/{n:03} HTTP/1.1\r\nHost: preview-{n%9}.doomstadt.test\r\nX-Case: SIM-{n:03}\r\n\r\n".encode()
        return tcp(source, dest, sport, 80, 1000 + n*10, payload, n + 100)
    if n % 5 == 2:
        return tcp(source, dest, sport, 443, 1000 + n*10, tls_hello(f"{['vault-stage', 'gift-cache', 'snow-lab', 'winter-test'][n%4]}-{n:03}.doomstadt.test"), n + 100)
    if n % 5 == 3:
        return udp(source, dest, sport, 123, b"\x1b" + bytes(47), n + 100)
    payload = f"POST /inventory/audit HTTP/1.1\r\nHost: warehouse-{n%7}.doomstadt.test\r\nContent-Length: 11\r\nX-Case: SIM-{n:03}\r\n\r\nstatus=TEST".encode()
    return tcp(source, dest, sport, 8080, 1000 + n*10, payload, n + 100)


frames = [background_frame(n) for n in range(120)]
frames.insert(22, tcp(client, relay, 50201, 443, 1000, tls_hello("decoy-vault.doomstadt.test"), 2001))
frames.insert(71, tcp(client, relay, 50202, 443, 2000, tls_hello("vault.winter.latveria.test"), 2002))
frames.insert(99, tcp("10.24.12.21", "203.0.113.88", 50203, 443, 3000, tls_hello("vault-preview.latveria.test"), 2003))
pcap("wireshark-03.pcap", frames)

frames = [background_frame(n + 200) for n in range(170)]
current_txt = [
    udp(client, resolver, 53100, 53, dns_query("star-key.doomstadt.test", 16), 3001),
    udp(resolver, client, 53, 53100, dns_txt("star-key.doomstadt.test", "part=1;data=FLAG{DNS_"), 3002),
    udp(client, resolver, 53101, 53, dns_query("star-key-2.doomstadt.test", 16, 0x3243), 3003),
    udp(resolver, client, 53, 53101, dns_txt("star-key-2.doomstadt.test", "part=2;data=SNOWSTAR}", 0x3243), 3004),
]
frames[45:45] = current_txt[:2]
frames[118:118] = current_txt[2:]
for i in range(12):
    name = f"old-key-{i:02}.doomstadt.test"
    frames.insert(10 + i*11, udp(resolver, f"10.24.12.{20+i}", 53, 53200+i, dns_txt(name, f"retired=FLAG{{OLD_STAR_{i:02}}}", 0x4000+i), 3100+i))
pcap("wireshark-04.pcap", frames)

body = b"POST /star/restore HTTP/1.1\r\nHost: relay.doomstadt.test\r\nContent-Length: 29\r\nX-Case: JA-W05\r\n\r\nseal=FLAG{PACKET_REASSEMBLED}"
cuts = [0, 24, 63, 92, len(body)]
frames = [background_frame(n + 500) for n in range(250)]
decoy = b"POST /star/restore HTTP/1.1\r\nHost: relay.doomstadt.test\r\nContent-Length: 22\r\nX-Case: SIM-W05\r\n\r\nseal=FLAG{DRAFT_ONLY}"
frames.insert(32, tcp("10.24.12.19", relay, 50300, 80, 9000, decoy, 4000))
for offset, at in enumerate([80, 108, 141, 177]):
    segment = body[cuts[offset]:cuts[offset+1]]
    frames.insert(at, tcp(client, relay, 50301, 80, 1000 + cuts[offset], segment, 4001 + offset))
frames.insert(214, tcp("10.24.13.33", "203.0.113.114", 50302, 80, 5000, b"GET /star/restore HTTP/1.1\r\nHost: training.doomstadt.test\r\n\r\n", 4010))
pcap("wireshark-05.pcap", frames)


def fat12_image(name: str, files: list[tuple[str, str, int, bool]]) -> None:
    """Create a 1 MiB FAT12 superfloppy with small root files and deleted entries."""
    img = bytearray(1024 * 1024)
    boot = img[:512]
    boot[0:3] = b"\xeb\x3c\x90"
    boot[3:11] = b"JAFORENS"
    struct.pack_into("<HBHBHHBHHHII", boot, 11, 512, 1, 1, 2, 64, 2048, 0xf8, 6, 32, 64, 0, 0)
    boot[36:39] = b"\x80\0\x29"
    boot[39:43] = b"JA26"
    boot[43:54] = b"DOOMWINTER "
    boot[54:62] = b"FAT12   "
    boot[510:512] = b"\x55\xaa"
    img[:512] = boot
    fat = bytearray(6 * 512)
    fat[:3] = b"\xf8\xff\xff"
    root_start = (1 + 12) * 512
    data_start = (1 + 12 + 4) * 512

    def set_fat(cluster: int, value: int) -> None:
        offset = cluster + cluster // 2
        pair = fat[offset] | (fat[offset + 1] << 8)
        pair = ((pair & 0x000f) | (value << 4)) if cluster & 1 else ((pair & 0xf000) | value)
        fat[offset] = pair & 255
        fat[offset + 1] = (pair >> 8) & 255

    next_cluster = 2
    for index, (filename, text, attrs, deleted) in enumerate(files):
        data = text.encode()
        assert index < 64 and len(data) <= 8192
        cluster = next_cluster
        cluster_count = max(1, (len(data) + 511) // 512)
        next_cluster += cluster_count
        for part in range(cluster_count):
            chunk = data[part*512:(part+1)*512]
            offset = data_start + (cluster + part - 2) * 512
            img[offset:offset + len(chunk)] = chunk
            if not deleted:
                set_fat(cluster + part, cluster + part + 1 if part + 1 < cluster_count else 0xfff)
        stem, ext = filename.upper().split(".")
        entry = bytearray(32)
        entry[:11] = f"{stem:<8}{ext:<3}".encode()
        if deleted:
            entry[0] = 0xe5
        entry[11] = attrs
        # FAT date: 2026-12-05, with times offset by record index.
        stamp = ((2026 - 1980) << 9) | (12 << 5) | 5
        fat_time = ((10 + index // 6) % 24) << 11 | (index % 6) * 10 << 5
        struct.pack_into("<HHHHHHHI", entry, 14, fat_time, stamp, stamp, 0, fat_time, stamp, cluster, len(data))
        img[root_start + index * 32:root_start + (index + 1) * 32] = entry
    img[512:512 + len(fat)] = fat
    img[(1 + 6) * 512:(1 + 12) * 512] = fat
    put(name, img)


def disk_noise(count: int, stem: str, deleted_every: int = 0) -> list[tuple[str, str, int, bool]]:
    results = []
    for i in range(count):
        filename = f"{stem}{i:04}.TXT"
        attrs = [0x20, 0x02, 0x04][i % 3]
        deleted = bool(deleted_every and i % deleted_every == deleted_every - 1)
        results.append((filename, f"Doomstadt winter paperwork {i:04}. Status: {['DRAFT', 'RETIRED', 'TEST'][i%3]}. Seal: FLAG{{ARCHIVE_DECOY_{i:04}}}\n", attrs, deleted))
    return results


fat12_image("autopsy-01.img", [
    ("NOTICE.TXT", "Doomstadt parcel desk, approved seal: FLAG{PARCEL_LEDGER_OPEN}\n", 0x20, False),
    ("DRAFT.TXT", "Old rehearsal seal: FLAG{DRAFT_ONLY}\n", 0x20, False),
] + disk_noise(8, "P"))
fat12_image("autopsy-02.img", [
    ("ROUTES.CSV", "route,status,seal\nNORTH,RETIRED,FLAG{OLD_ROUTE}\nAURORA,APPROVED,FLAG{AURORA_MANIFEST}\nSOUTH,TEST,FLAG{TEST_ROUTE}\n", 0x20, False),
    ("README.TXT", "Inspect ROUTES.CSV and use the approved AURORA row.\n", 0x20, False),
] + disk_noise(14, "R"))
fat12_image("autopsy-03.img", disk_noise(14, "V") + [
    ("PUBLIC.TXT", "Public notice: no final seal here.\n", 0x20, False),
    ("VAULT.TXT", "Hidden + system file. Winter Star access seal: FLAG{HIDDEN_GIFT_VAULT}\n", 0x06, False),
] + disk_noise(14, "G"))
fat12_image("autopsy-04.img", [
    ("INDEX.TXT", "Doom's clerk deleted the live route note. Recover the deleted root file named ?OUTE.TXT.\n", 0x20, False),
] + disk_noise(18, "D", deleted_every=4) + [
    ("ROUTE.TXT", "Recovered deleted route seal: FLAG{DELETED_SLEIGH_ROUTE}\n", 0x20, True),
    ("OLD.TXT", "Retired seal: FLAG{OLD_SLEIGH_ROUTE}\n", 0x20, False),
] + disk_noise(18, "Q", deleted_every=5))
timeline = "event,minute,status,file\n" + "".join(
    f"{['parcel-audit', 'star-rehearsal', 'ribbon-check'][i%3]},{20+i},{['approved', 'retired', 'draft'][i%3]},T{i:04}.TXT\n"
    for i in range(34)
) + "star-restoration,61,approved,SEAL.TXT\n"
fat12_image("autopsy-05.img", [
    ("TIMELINE.CSV", timeline, 0x20, False),
    ("DRAFT.TXT", "draft=FLAG{DRAFT_STAR}\n", 0x20, False),
] + disk_noise(34, "T") + [
    ("SEAL.TXT", "approved=FLAG{HOLIDAY_STAR_RESTORED}\n", 0x20, False),
    ("OLD.TXT", "retired=FLAG{RETIRED_STAR}\n", 0x20, False),
] + disk_noise(8, "U"))


put("encoding-01.txt", "Doom's silver wrapping, hex ASCII:\n46 4c 41 47 7b 49 52 4f 4e 5f 48 4f 4c 4c 59 7d\n")
put("encoding-02.txt", "Rocket's ornament: Base64 first, then ROT13 the decoded text.\n" + base64.b64encode(b"SYNT{EVOOBA_EVOOBA}").decode() + "\n")
percent = lambda data: "".join("%%%02X" % b for b in base64.b64encode(data))
route_lines = [f"route_preview_{i:02}={percent(f'FLAG{{ROUTE_DRAFT_{i:02}}}'.encode())}" for i in range(26)]
route_lines.insert(14, "route=" + percent(b"FLAG{MISTLETOE_RELAY}"))
put("encoding-03.txt", "Sleigh dispatch URL fields. Only the unqualified route= line is approved; percent-decode, then Base64-decode it.\n" + "\n".join(route_lines) + "\n")
key = 0x2a
xor_line = lambda value: bytes(b ^ key for b in value.encode()).hex(" ")
ward_lines = [f"ward=draft-{i:02}; bytes={xor_line(f'FLAG{{WARD_DRAFT_{i:02}}}')}" for i in range(30)]
ward_lines.insert(18, f"ward=live; bytes={xor_line('FLAG{XOR_WINTER_WARD}')}" )
put("encoding-04.txt", "Doctor Strange's XOR ward ledger. Use ward=live and XOR each hex byte with the one-byte key 0x2a; then read ASCII.\n" + "\n".join(ward_lines) + "\n")
layered = lambda value: base64.b64encode(codecs.encode(value, "rot_13").encode()).decode()[::-1]
seal_lines = [f"seal=draft-{i:02}; payload={layered(f'FLAG{{LAYER_DRAFT_{i:02}}}')}" for i in range(36)]
seal_lines.insert(23, f"seal=final; payload={layered('FLAG{THREE_LAYER_STAR}')}" )
put("encoding-05.txt", "Doom's three-layer seal ledger. Use seal=final: reverse its payload, Base64-decode, then ROT13.\n" + "\n".join(seal_lines) + "\n")


random.seed(2424)
agents = ["rocket", "moon-knight", "winter-guard", "doombot-17", "silver-surfer", "strange"]
events = ["telemetry.heartbeat", "route.observe", "cache.read", "dns.lookup", "policy.review", "tls.handshake", "ornament.inspect", "ledger.audit", "seal.stage", "agent.message"]
decoys = {
    174: {"agent": "winter-guard", "event": "route.commit", "case": "JA-T01", "approved": False, "exit_ip": "203.0.113.21", "status": "rejected"},
    466: {"agent": "rocket", "event": "ornament.decode", "case": "JA-T02", "ornament_id": "ornament-6", "encoding": "base64", "payload": base64.b64encode(b"FLAG{DRAFT_ORNAMENT}").decode()},
    790: {"agent": "moon-knight", "event": "ledger.decode", "case": "JA-T03", "ledger_id": "frost-ledger-37", "encoding": "hex-ascii", "payload": b"FLAG{OLD_LEDGER}".hex()},
    1120: {"agent": "strange", "event": "plan.bind", "case": "JA-T04", "ticket": "STAR-24", "status": "draft", "route_id": "NORTH-GATE-11"},
    1478: {"agent": "silver-surfer", "event": "seal.part", "case": "JA-T05", "chain": "truce-draft", "ordinal": 1, "encoding": "base64", "payload": base64.b64encode(b"FLAG{DRAFT_").decode()},
    1480: {"agent": "silver-surfer", "event": "seal.part", "case": "JA-T05", "chain": "truce-draft", "ordinal": 2, "encoding": "base64", "payload": base64.b64encode(b"TRUCE}").decode()},
    1482: {"agent": "winter-guard", "event": "seal.approve", "case": "JA-T05", "chain": "truce-draft", "status": "rejected", "parts": 2},
}
targets = {
    187: {"agent": "winter-guard", "event": "route.commit", "case": "JA-T01", "approved": True, "exit_ip": "203.0.113.77", "note": "Final approved exit for the Holiday Star relay"},
    473: {"agent": "rocket", "event": "ornament.decode", "case": "JA-T02", "ornament_id": "ornament-7", "encoding": "base64", "payload": base64.b64encode(b"FLAG{ROCKETS_RED_ORNAMENT}").decode()},
    801: {"agent": "moon-knight", "event": "ledger.decode", "case": "JA-T03", "ledger_id": "frost-ledger-38", "encoding": "hex-ascii", "payload": b"FLAG{FROST_LEDGER_38}".hex()},
    1136: {"agent": "strange", "event": "plan.bind", "case": "JA-T04", "ticket": "STAR-24", "status": "committed", "route_id": "NORTH-GATE-12"},
    1488: {"agent": "silver-surfer", "event": "seal.part", "case": "JA-T05", "chain": "truce-final", "ordinal": 1, "encoding": "base64", "payload": base64.b64encode(b"FLAG{DOOMSTAR_").decode()},
    1490: {"agent": "silver-surfer", "event": "seal.part", "case": "JA-T05", "chain": "truce-final", "ordinal": 2, "encoding": "base64", "payload": base64.b64encode(b"RESTORED}").decode()},
    1492: {"agent": "winter-guard", "event": "seal.approve", "case": "JA-T05", "chain": "truce-final", "status": "approved", "parts": 2},
}
lines = []
start = datetime(2026, 12, 5, 8, 0, tzinfo=timezone.utc)
for n in range(1, 12001):
    event = events[n % len(events)]
    encoding = ["base64", "hex-ascii", "plain"][n % 3]
    message = f"Doomstadt {event} check {n:04d}"
    record = {
        "ts": (start + timedelta(seconds=n)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "seq": n,
        "agent": agents[n % len(agents)],
        "event": event,
        "case": f"SIM-{n % 67:02}",
        "task_id": f"TASK-{n % 113:03}",
        "status": ["candidate", "queued", "reviewed", "rejected"][n % 4],
        "src_ip": f"10.24.{12 + n % 4}.{9 + (n*7) % 35}",
        "src_port": 41000 + n % 2000,
        "dst_ip": f"{['192.0.2', '198.51.100', '203.0.113'][n % 3]}.{10 + (n*11) % 200}",
        "dst_port": [53, 80, 443, 8080, 8443][n % 5],
        "encoding": encoding,
        "payload": base64.b64encode(message.encode()).decode() if encoding == "base64" else message.encode().hex() if encoding == "hex-ascii" else message,
    }
    if n in decoys:
        record = {"ts": record["ts"], "seq": n, **decoys[n]}
    if n in targets:
        record = {"ts": record["ts"], "seq": n, **targets[n]}
    elif n > 1600 and n % 89 == 0:
        record.update({"case": "JA-T05", "event": "seal.part", "chain": f"truce-draft-{n % 17}", "ordinal": n % 3 + 1, "status": "rejected"})
    elif n > 1600 and n % 97 == 0:
        record.update({"case": "JA-T01", "event": "route.commit", "approved": False, "exit_ip": record["dst_ip"]})
    lines.append(json.dumps(record, separators=(",", ":")))
put("winter-agent-transcript.jsonl", "\n".join(lines) + "\n")

print(f"Generated JA VM evidence in {OUT}")
