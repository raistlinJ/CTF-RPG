#!/usr/bin/env python3
"""Populate a disposable x86-64 Linux VM with fictional Doom winter evidence.

Run only inside the clean capture VM. This program keeps named processes,
sockets, mapped regions, and open files alive while QEMU captures guest RAM.
"""

import base64
import ctypes
import mmap
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

ROOT = Path('/home/lab/doomwinter')
ROOT.mkdir(parents=True, exist_ok=True)
CHILDREN = []
KEEP = []


def name_process(name):
    ctypes.CDLL(None).prctl(15, ctypes.c_char_p(name.encode()), 0, 0, 0)


def spawn(name, *args):
    child = subprocess.Popen([sys.executable, __file__, 'worker', name, *args],
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL)
    CHILDREN.append(child)


def connect_udp(ip, port):
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.connect((ip, port))
    KEEP.append(sock)


def hold_file(filename, content):
    path = ROOT / filename
    path.write_text(content)
    handle = path.open('rb')
    KEEP.append(handle)
    return path


def hold_rwx(payload):
    region = mmap.mmap(-1, 4096, flags=mmap.MAP_PRIVATE | mmap.MAP_ANONYMOUS,
                       prot=mmap.PROT_READ | mmap.PROT_WRITE | mmap.PROT_EXEC)
    region.write(b'\x90\x90' + payload + b'\x00' * (4096 - 2 - len(payload)))
    KEEP.append(region)


def worker(role, args):
    name_process(role)
    if role == 'winter-sync':
        spawn('doom-update')
        spawn('cocoa-notify')
    elif role == 'giftledger':
        encoded = base64.b64encode('FLAG{IRON_MISTLETOE}'.encode('utf-16le')).decode()
        spawn('mistletoe-cmd', '-EncodedCommand', encoded)
        spawn('health-cmd', '-Command', 'holiday-health-check')
    elif role == 'doom-update':
        connect_udp('198.51.100.73', 8443)
        hold_file('doom-update.log', 'Latverian updater route: production\n')
    elif role == 'cocoa-notify':
        connect_udp('203.0.113.19', 80)
    elif role == 'ribbon':
        hold_rwx(b'FLAG{RIBBON_INJECT}')
        hold_file('ribbon-readme.txt', 'Experimental winter ward.\n')
    elif role == 'archive-worker':
        hold_file('STAR-TRUCE-42.txt', 'SEAL=FLAG{STAR_TRUCE_42}\n')
        for n in range(18):
            hold_file(f'archive-draft-{n:02}.txt', f'SEAL=FLAG{{ARCHIVE_DRAFT_{n:02}}}\n')
    elif role == 'star-lift':
        connect_udp('203.0.113.101', 8443)
        hold_rwx(b'FLAG{ICE_DREAM}')
        hold_file('THRONE-CHANNEL.txt', 'SEAL=FLAG{THRONE_CHANNEL}\n')
        for n in range(18):
            hold_file(f'throne-draft-{n:02}.txt', f'SEAL=FLAG{{THRONE_DRAFT_{n:02}}}\n')
    elif role.startswith('parcel-'):
        n = int(role.split('-')[1])
        connect_udp(['192.0.2.25', '203.0.113.88', '198.51.100.44'][n % 3],
                    [53, 443, 8080][n % 3])
        hold_file(f'parcel-{n:02}.txt', f'Doomstadt parcel draft {n:02}\n')
    elif role.startswith('star-health-'):
        n = int(role.split('-')[-1])
        connect_udp(['192.0.2.99', '203.0.113.49'][n % 2], 8000 + n)
        hold_file(f'star-health-{n:02}.txt', f'Star health rehearsal {n:02}\n')
    while True:
        time.sleep(60)


def stage(which):
    name_process(f'{which}-supervisor')
    if which == 'ja':
        spawn('winter-sync')
        spawn('giftledger')
        spawn('ribbon')
        spawn('archive-worker')
        for n in range(24):
            spawn(f'parcel-{n:02}')
    elif which == 'story':
        spawn('star-lift')
        for n in range(24):
            spawn(f'star-health-{n:02}')
    else:
        raise ValueError(which)
    while True:
        time.sleep(60)


if __name__ == '__main__':
    if sys.argv[1] == 'worker':
        worker(sys.argv[2], sys.argv[3:])
    else:
        stage(sys.argv[1])
