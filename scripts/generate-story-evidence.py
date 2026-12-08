#!/usr/bin/env python3
"""Generate fictional, deterministic Story branch VM evidence."""
from __future__ import annotations
import base64
import codecs
import json
import socket
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'theme-packs/STORY-challenges'
OUT.mkdir(parents=True, exist_ok=True)

def put(name, value):
    (OUT / name).write_bytes(value.encode() if isinstance(value, str) else value)

def checksum(value):
    if len(value) % 2: value += b'\0'
    total = sum(struct.unpack('!' + 'H' * (len(value)//2), value))
    while total >> 16: total = (total & 65535) + (total >> 16)
    return (~total) & 65535

def packet(src, dst, proto, payload, ident):
    source, dest = socket.inet_aton(src), socket.inet_aton(dst)
    ip = bytearray(struct.pack('!BBHHHBBH4s4s', 0x45, 0, 20+len(payload), ident % 65536, 0x4000, 64, proto, 0, source, dest))
    struct.pack_into('!H', ip, 10, checksum(ip))
    return bytes.fromhex('0200241200010200241200020800') + ip + payload

def udp(src, dst, sport, dport, body, ident):
    header = struct.pack('!HHHH', sport, dport, 8+len(body), 0)
    pseudo = socket.inet_aton(src)+socket.inet_aton(dst)+struct.pack('!BBH',0,17,len(header)+len(body))
    header = struct.pack('!HHHH', sport,dport,8+len(body),checksum(pseudo+header+body))
    return packet(src,dst,17,header+body,ident)

def tcp(src,dst,sport,dport,seq,body,ident):
    header = struct.pack('!HHIIHHHH',sport,dport,seq,1,(5<<12)|0x18,8192,0,0)
    pseudo = socket.inet_aton(src)+socket.inet_aton(dst)+struct.pack('!BBH',0,6,len(header)+len(body))
    header = struct.pack('!HHIIHHHH',sport,dport,seq,1,(5<<12)|0x18,8192,checksum(pseudo+header+body),0)
    return packet(src,dst,6,header+body,ident)

def qname(name): return b''.join(bytes([len(p)])+p.encode() for p in name.split('.'))+b'\0'
def dns_query(name,qtype=1,txid=0x5200): return struct.pack('!HHHHHH',txid,0x0100,1,0,0,0)+qname(name)+struct.pack('!HH',qtype,1)
def dns_txt(name,value,txid=0x5200):
    query=qname(name)+struct.pack('!HH',16,1)
    body=bytes([len(value)])+value.encode()
    answer=b'\xc0\x0c'+struct.pack('!HHIH',16,1,60,len(body))+body
    return struct.pack('!HHHHHH',txid,0x8180,1,1,0,0)+query+answer

def pcap(name,frames):
    out=bytearray(struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,65535,1))
    for i,frame in enumerate(frames): out+=struct.pack('<IIII',1796476800+i,i*1000,len(frame),len(frame))+frame
    put(name,out)

def background(n):
    source=f'10.31.{1+n%5}.{10+(n*7)%39}'
    dest=f"{['192.0.2','198.51.100','203.0.113'][n%3]}.{20+(n*13)%180}"
    sport=42000+n
    if n%5==0: return udp(source,'10.31.1.1',sport,53,dns_query(f'parcel-{n:03}.winterstar.test',txid=0x6000+n),n)
    if n%5==1: return tcp(source,dest,sport,80,1000+n*100,f'GET /audit/{n:03} HTTP/1.1\r\nHost: audit.winterstar.test\r\n\r\n'.encode(),n)
    if n%5==2: return tcp(source,dest,sport,443,1000+n*100,b'\x16\x03\x01\x00\x08\x01\x00\x00\x04\x03\x03\x00\x00',n)
    if n%5==3: return udp(source,dest,sport,123,b'\x1b'+bytes(47),n)
    return tcp(source,dest,sport,8080,1000+n*100,f'POST /preview HTTP/1.1\r\nX-Case: DRAFT-{n:03}\r\nContent-Length: 6\r\n\r\nDRAFT\n'.encode(),n)

client='10.31.1.8'; beacon='198.51.100.64'; resolver='10.31.1.1'
frames=[background(n) for n in range(150)]
frames.insert(30,tcp(client,'203.0.113.62',50100,8443,1000,b'POST /heat/beacon HTTP/1.1\r\nX-Case: REHEARSAL\r\n\r\n',4001))
frames.insert(91,tcp(client,beacon,50101,8443,2000,b'POST /heat/beacon HTTP/1.1\r\nHost: beacon.winterstar.test\r\nX-Case: STORY-01\r\nX-Status: approved\r\n\r\n',4002))
pcap('story-01-beacon.pcap',frames)
frames=[background(n+200) for n in range(180)]
for i in range(12):
    frames.insert(9+i*12,udp(resolver,f'10.31.1.{20+i}',53,53000+i,dns_txt(f'old-key-{i:02}.winterstar.test',f'retired=FLAG{{DRAFT_{i:02}}}',0x5400+i),5000+i))
frames.insert(52,udp(resolver,client,53,53100,dns_txt('key.winterstar.test','part=1;status=current;data=FLAG{NORTH_',0x5501),5501))
frames.insert(138,udp(resolver,client,53,53101,dns_txt('key-2.winterstar.test','part=2;status=current;data=GLASS}',0x5502),5502))
pcap('story-02-key.pcap',frames)
body=b'POST /gateway/open HTTP/1.1\r\nHost: gate.winterstar.test\r\nX-Case: STORY-03\r\nX-Route-Seal: FLAG{FROST_PASS_9}\r\nContent-Length: 4\r\n\r\nOPEN'
frames=[background(n+500) for n in range(220)]
frames.insert(41,tcp(client,beacon,50200,80,7000,b'POST /gateway/open HTTP/1.1\r\nX-Case: DRAFT-03\r\nX-Route-Seal: FLAG{OLD_PASS}\r\n\r\n',6000))
cuts=[0,31,78,len(body)]
for i,at in enumerate([72,125,182]): frames.insert(at,tcp(client,beacon,50201,80,1000+cuts[i],body[cuts[i]:cuts[i+1]],6001+i))
pcap('story-03-gateway.pcap',frames)

# Small but structurally valid FAT12 disk images with dense root directories.
def fat12(name,files):
    image=bytearray(256*512); boot=bytearray(512)
    boot[:3]=b'\xeb\x3c\x90';boot[3:11]=b'STORYCTF'
    struct.pack_into('<HBHBHHBHHHII',boot,11,512,1,1,2,64,256,0xf8,6,32,64,0,0)
    boot[36:39]=b'\x80\0\x29';boot[39:43]=b'ST26';boot[43:54]=b'WINTERSTAR ';boot[54:62]=b'FAT12   ';boot[510:512]=b'\x55\xaa';image[:512]=boot
    fat=bytearray(3072);fat[:3]=b'\xf8\xff\xff';root=13*512;data_start=17*512;cluster=2
    def setfat(c,v):
        offset=c+c//2;pair=fat[offset]|fat[offset+1]<<8
        pair=((pair&15)|(v<<4)) if c&1 else ((pair&0xf000)|v)
        fat[offset]=pair&255;fat[offset+1]=(pair>>8)&255
    for i,(filename,text,attrs,deleted) in enumerate(files):
        assert i<64
        value=text.encode();count=max(1,(len(value)+511)//512);first=cluster
        for part in range(count):
            chunk=value[part*512:(part+1)*512];start=data_start+(cluster-2)*512;image[start:start+len(chunk)]=chunk
            if not deleted:setfat(cluster,cluster+1 if part<count-1 else 0xfff)
            cluster+=1
        stem,ext=filename.upper().split('.');entry=bytearray(32);entry[:11]=f'{stem:<8}{ext:<3}'.encode();entry[11]=attrs
        if deleted:entry[0]=0xe5
        date=((2026-1980)<<9)|(12<<5)|5;time=((10+i//6)%24)<<11|((i%6)*10)<<5
        struct.pack_into('<HHHHHHHI',entry,14,time,date,date,0,time,date,first,len(value))
        image[root+i*32:root+(i+1)*32]=entry
    image[512:3584]=fat;image[3584:6656]=fat;put(name,image)

def paperwork(count,prefix,deleted_mod=0):
    return [(f'{prefix}{i:04}.TXT',f'Doomstadt {prefix} record {i:04}; status=retired; seal=FLAG{{DRAFT_{prefix}_{i:04}}}\n',0x20,bool(deleted_mod and i%deleted_mod==deleted_mod-1)) for i in range(count)]
manifest='route,status,seal\n'+''.join(f'{r},{s},FLAG{{{r}_{s}_{i:02}}}\n' for i,(r,s) in enumerate((['NORTH','SOUTH','EAST','WEST'][j%4],['draft','retired','test'][j%3]) for j in range(35)))+'NIGHT,approved,FLAG{NIGHT_MANIFEST}\n'
fat12('story-04-manifest.img',[('ROUTES.CSV',manifest,0x20,False)]+paperwork(35,'M'))
fat12('story-05-deleted.img',[('INDEX.TXT','The active dispatch was deleted as ?ON.TXT. Recover its data cluster; old notes are rehearsals.\n',0x20,False)]+paperwork(18,'D',4)+[('ION.TXT','current=FLAG{ARCHIVE_ION}\n',0x20,True),('OLD.TXT','retired=FLAG{OLD_ION}\n',0x20,False)]+paperwork(18,'Q',5))
fat12('story-06-hidden.img',paperwork(24,'P')+[('PUBLIC.TXT','The tunnel dispatch was marked hidden and system.\n',0x20,False),('TUNNEL.TXT','current=FLAG{TUNNEL_VECTOR}\n',0x06,False)]+paperwork(20,'V'))

rot=lambda s:codecs.encode(s,'rot_13')
b64=lambda s:base64.b64encode(s.encode()).decode()
put('story-07-echo.txt','Doctor Strange: use status=live, Base64-decode its payload, then ROT13.\n'+'\n'.join([f'status=draft-{i:02};payload={b64(rot(f"FLAG{{ECHO_DRAFT_{i:02}}}"))}' for i in range(35)]+[f'status=live;payload={b64(rot("FLAG{ECHO_OF_YULE}"))}'])+'\n')
key=0x2a
put('story-08-rune.txt','The live rune uses one-byte XOR key 0x2a. Convert its hex bytes, XOR, then read ASCII.\n'+'\n'.join([f'rune=draft-{i:02};bytes={bytes(b^key for b in f"FLAG{{RUNE_DRAFT_{i:02}}}".encode()).hex()}' for i in range(44)]+[f'rune=live;bytes={bytes(b^key for b in b"FLAG{RUNESTONE_42}").hex()}'])+'\n')
layer=lambda s:b64(rot(s))[::-1]
put('story-09-orbit.txt','The rune-selected seal is status=final. Reverse its payload, Base64-decode, then ROT13.\n'+'\n'.join([f'status=draft-{i:02};payload={layer(f"FLAG{{ORBIT_DRAFT_{i:02}}}")}' for i in range(48)]+[f'status=final;payload={layer("FLAG{ORBITAL_ROUTE}")}'])+'\n')

agents=['doombot-12','silver-surfer','winter-guard','rocket','doom-clerk','strange']
events=['telemetry.heartbeat','route.observe','cache.read','seal.stage','relay.audit','agent.message','gift.inspect','policy.review']
def transcript(name,count,targets):
    lines=[]
    for n in range(1,count+1):
        item={'seq':n,'ts':f'2026-12-05T{10+n//600:02}:{n//10%60:02}:{n%60:02}Z','agent':agents[n%6],'event':events[n%8],'case':f'SIM-{n%79:02}','status':['draft','queued','retired'][n%3], 'src_ip':f'10.31.{n%5+1}.{10+(n*7)%39}','dst_ip':f'{["192.0.2","198.51.100","203.0.113"][n%3]}.{10+(n*11)%190}','src_port':43000+n%2000,'dst_port':[53,80,443,8443,8080][n%5],'payload':b64(f'Doomstadt audit {n:04}')}
        item.update(targets.get(n,{}));lines.append(json.dumps(item,separators=(',',':')))
    put(name,'\n'.join(lines)+'\n')
transcript('story-13-agents.jsonl',3000,{170:{'case':'STORY-13','event':'relay.commit','approved':False,'exit_ip':'203.0.113.98'},421:{'case':'STORY-13','event':'relay.commit','approved':True,'exit_ip':'203.0.113.211'}})
transcript('story-14-agents.jsonl',4000,{246:{'case':'STORY-14','event':'seal.audit','status':'retired','seal_id':'WARMTH-7','encoding':'hex-ascii','payload':b'FLAG{DRAFT_OVERRIDE}'.hex()},584:{'case':'STORY-14','event':'seal.audit','status':'accepted','seal_id':'WARMTH-7','encoding':'hex-ascii','payload':b'FLAG{WARMTH_OVERRIDE}'.hex()}})
transcript('story-15-agents.jsonl',5000,{192:{'case':'STORY-15','event':'seal.part','chain':'truce-draft','ordinal':1,'encoding':'base64','payload':b64('FLAG{DRAFT_')},481:{'case':'STORY-15','event':'seal.part','chain':'truce-final','ordinal':1,'encoding':'base64','payload':b64('FLAG{WINTER_')},618:{'case':'STORY-15','event':'seal.part','chain':'truce-final','ordinal':2,'encoding':'base64','payload':b64('STAR_')},793:{'case':'STORY-15','event':'seal.part','chain':'truce-final','ordinal':3,'encoding':'base64','payload':b64('REBORN}')},807:{'case':'STORY-15','event':'seal.approve','chain':'truce-final','status':'approved','parts':3}})

print(f'Generated Story VM evidence in {OUT}')
