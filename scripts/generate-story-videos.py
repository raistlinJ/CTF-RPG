#!/usr/bin/env python3
"""Render captioned Winter Dominion story cutscenes and the ten-second ending."""
from __future__ import annotations
import json
import math
import struct
import subprocess
import tempfile
import textwrap
import wave
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
SPEC=json.loads((ROOT/'themes/student-branches/STORY_CUTSCENES.json').read_text())
OUT=ROOT/'public/videos/student-branches/story'
MAPS=ROOT/'public/themes/doom-holiday/maps'
SPRITES=ROOT/'public/themes/doom-holiday/sprites'
OUT.mkdir(parents=True,exist_ok=True)

ACTORS=[
    'santa-claus', 'aurora-engineer', 'santa-claus',
    'squirrel-girl', 'doombot', 'squirrel-girl',
    'doctor-strange', 'snowglobe-keeper', 'doctor-strange',
    'rocket-raccoon', 'doombot', 'rocket-raccoon',
    'silver-surfer', 'silver-surfer', 'doctor-doom',
]
NEXT_GUIDE={2:'squirrel-girl',4:'doctor-strange',8:'rocket-raccoon',10:'silver-surfer'}

def text_filter(path,x,y,size,color,start=0,end=None):
    escaped=str(path).replace('\\','\\\\').replace(':','\\:').replace("'","\\'")
    active=f"between(t\\,{start}\\,{end})" if end is not None else f"gte(t\\,{start})"
    return f"drawtext=font=Sans:textfile='{escaped}':expansion=none:fontsize={size}:fontcolor={color}:x={x}:y={y}:line_spacing=5:enable={active}"

def write_caption(directory,name,value):
    path=directory/name;path.write_text(value)
    return path

def motif_filters(index,accent):
    """Five visual motifs, with a different highlighted step in each act."""
    act=(index-1)//3
    step=(index-1)%3
    stroke=f'{accent}@0.9'
    fill=f'{accent}@0.28'
    result=['drawbox=x=29:y=238:w=330:h=66:c=0x06131f@0.52:t=fill']
    if act==0:  # packets moving through a relay
        result+=['drawbox=x=48:y=267:w=210:h=2:c='+stroke+':t=fill']
        for n,x in enumerate([42,139,236]):
            if n==step:result.append(f'drawbox=x={x}:y=254:w=28:h=28:c={fill}:t=fill:enable=gte(t\\,1)')
            result.append(f'drawbox=x={x}:y=254:w=28:h=28:c={stroke}:t=2')
    elif act==1:  # an archive of three candidate files
        for n,x in enumerate([47,133,219]):
            if n==step:result.append(f'drawbox=x={x}:y=250:w=54:h=40:c={fill}:t=fill:enable=gte(t\\,1)')
            result.extend([f'drawbox=x={x}:y=250:w=54:h=40:c={stroke}:t=2',f'drawbox=x={x+7}:y=260:w=30:h=2:c={stroke}:t=fill',f'drawbox=x={x+7}:y=270:w=38:h=2:c={stroke}:t=fill'])
    elif act==2:  # frost wards nested around a live rune
        for n,size in enumerate([52,38,24]):
            x=166-size//2;y=272-size//2
            result.append(f'drawbox=x={x}:y={y}:w={size}:h={size}:c={fill if n==step else stroke}:t={"fill" if n==step else 2}'+(':enable=gte(t\\,1)' if n==step else ''))
        result.extend([f'drawbox=x=68:y=270:w=45:h=2:c={stroke}:t=fill',f'drawbox=x=221:y=270:w=45:h=2:c={stroke}:t=fill'])
    elif act==3:  # process tree and an outbound channel
        result.extend([f'drawbox=x=71:y=267:w=194:h=2:c={stroke}:t=fill',f'drawbox=x=166:y=251:w=2:h=36:c={stroke}:t=fill'])
        for n,(x,y) in enumerate([(45,253),(142,239),(239,253)]):
            if n==step:result.append(f'drawbox=x={x}:y={y}:w=50:h=30:c={fill}:t=fill:enable=gte(t\\,1)')
            result.append(f'drawbox=x={x}:y={y}:w=50:h=30:c={stroke}:t=2')
    else:  # three agent records, one approved
        for n,y in enumerate([249,265,281]):
            if n==step:result.append(f'drawbox=x=48:y={y}:w=236:h=11:c={fill}:t=fill:enable=gte(t\\,1)')
            result.extend([f'drawbox=x=48:y={y}:w=236:h=11:c={stroke}:t=1',f'drawbox=x=57:y={y+5}:w={62+n*33}:h=2:c={stroke}:t=fill'])
    result.append(r'drawbox=x=31:y=300:w=92:h=2:c='+stroke+r':t=fill:enable=between(t\,0.4\,1.5)')
    result.append(r'drawbox=x=31:y=300:w=205:h=2:c='+stroke+r':t=fill:enable=between(t\,1.5\,2.7)')
    result.append(r'drawbox=x=31:y=300:w=306:h=2:c='+stroke+r':t=fill:enable=gte(t\,2.7)')
    return result

def render_scene(index,scene,phase,directory):
    title,subtitle,cue=scene[phase]
    act=write_caption(directory,f'{index}-{phase}-act.txt',scene['act'])
    headline=write_caption(directory,f'{index}-{phase}-headline.txt',textwrap.fill(title,26))
    detail=write_caption(directory,f'{index}-{phase}-detail.txt',textwrap.fill(subtitle,36))
    task=write_caption(directory,f'{index}-{phase}-task.txt',cue)
    accent='0x8deaff' if phase=='pre' else '0xffd277'
    actor=NEXT_GUIDE.get(index,ACTORS[index-1]) if phase=='post' else ACTORS[index-1]
    filters=[
        'drawbox=x=0:y=0:w=390:h=ih:c=0x061423@0.78:t=fill',
        'drawbox=x=15:y=16:w=610:h=328:c='+accent+'@0.58:t=2',
        'drawbox=x=386:y=38:w=3:h=272:c='+accent+'@0.62:t=fill',
    ]
    overlay=[
        'drawbox=x=28:y=79:w=328:h=2:c='+accent+'@0.72:t=fill',
        *motif_filters(index,accent),
        text_filter(act,30,35,14,accent,.1),
        text_filter(headline,30,103,25,accent,.35),
        text_filter(detail,30,178,16,'white',.85),
        text_filter(task,30,316,14,accent,2.05),
        'fade=t=in:st=0:d=0.24',
        'fade=t=out:st=3.7:d=0.3',
    ]
    graph='[0:v]scale=640:360:force_original_aspect_ratio=increase,crop=640:360,setsar=1,'+','.join(filters)+'[bg];[1:v]scale=-1:315,format=rgba,fade=t=in:st=0.15:d=0.55:alpha=1,fade=t=out:st=3.55:d=0.4:alpha=1[actor];[bg][actor]overlay=x=W-w-12+30*exp(-t*3):y=27:eval=frame:shortest=1:format=auto,'+','.join(overlay)+'[v]'
    path=OUT/f'story-{index:02}-{phase}.mp4'
    cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-loop','1','-framerate','12','-i',str(MAPS/scene['background']),'-loop','1','-framerate','12','-i',str(SPRITES/f'{actor}.webp'),'-t','4','-filter_complex',graph,'-map','[v]','-an','-c:v','libx264','-preset','veryfast','-crf','32','-pix_fmt','yuv420p','-movflags','+faststart',str(path)]
    subprocess.run(cmd,check=True)
    print(path.name,path.stat().st_size)

def ending_audio(path):
    rate=22050
    notes=[(0,392),(1.1,494),(2.2,587),(3.3,784),(4.5,587),(5.6,659),(6.7,784),(7.8,988)]
    with wave.open(str(path),'wb') as sound:
        sound.setnchannels(1);sound.setsampwidth(2);sound.setframerate(rate)
        chunks=[]
        for sample in range(rate*10):
            t=sample/rate;value=0
            for start,freq in notes:
                local=t-start
                if 0<=local<2.2:
                    envelope=(1-math.exp(-local*35))*math.exp(-local*1.35)
                    value+=envelope*(math.sin(2*math.pi*freq*local)+.35*math.sin(2*math.pi*2*freq*local))
            chunks.append(struct.pack('<h',max(-32767,min(32767,int(value*4800)))))
        sound.writeframes(b''.join(chunks))

def render_ending(directory):
    headline=[write_caption(directory,f'end-{i}.txt',textwrap.fill(value,23)) for i,value in enumerate(['THE STAR BREAKS FREE','DOOMSTADT THAWS','THE HOLIDAY TRUCE ENDURES'])]
    sub=[write_caption(directory,f'end-sub-{i}.txt',textwrap.fill(value,36)) for i,value in enumerate(['Doom\'s frost shatters above the throne.','Warm lights return across Latveria.','The Winter Star shines for everyone.'])]
    sound=directory/'ending.wav';ending_audio(sound)
    backgrounds=['castle-doom.webp','doomstadt-square.webp','truce-banquet.webp']
    actors=[ROOT/'public/themes/doom-holiday/bosses/doctor-doom.webp',SPRITES/'silver-surfer.webp',SPRITES/'santa-claus.webp']
    accents=['0x8deaff','0xffd277','0xfff0b0']
    inputs=[]
    for bg in backgrounds: inputs+=['-loop','1','-framerate','12','-i',str(MAPS/bg)]
    for actor in actors: inputs+=['-loop','1','-framerate','12','-i',str(actor)]
    inputs+=['-i',str(sound)]
    filters=[]
    for i in range(3):
        accent=accents[i]
        tint='0x071425@0.72' if i==0 else '0x251a14@0.68' if i==1 else '0x302015@0.62'
        filters.append(f'[{i}:v]scale=640:360:force_original_aspect_ratio=increase,crop=640:360,setsar=1,fps=12,trim=end_frame=40,setpts=PTS-STARTPTS,drawbox=x=0:y=0:w=390:h=ih:c={tint}:t=fill,drawbox=x=15:y=16:w=610:h=328:c={accent}@0.7:t=2,drawbox=x=29:y=82:w=330:h=2:c={accent}@0.8:t=fill[bg{i}]')
        filters.append(f'[{i+3}:v]scale=-1:315,format=rgba,fps=12,trim=end_frame=40,setpts=PTS-STARTPTS,fade=t=in:st=0.18:d=0.52:alpha=1,fade=t=out:st=3.0:d=0.33:alpha=1[hero{i}]')
        filters.append(f'[bg{i}][hero{i}]overlay=x=W-w-10+30*exp(-t*3):y=27:eval=frame:shortest=1:format=auto,fade=t=in:st=0:d=0.22,fade=t=out:st=3.08:d=0.25[s{i}]')
    filters.append('[s0][s1][s2]concat=n=3:v=1:a=0[base]')
    current='base'
    for i,(a,b) in enumerate([(0,3.33),(3.33,6.67),(6.67,10)]):
        nxt=f'phase{i}'
        band=accents[i]
        filters.append(f'[{current}]'+text_filter(headline[i],30,108,27,band,a,b)+','+text_filter(sub[i],30,191,17,'white',a,b)+f'[{nxt}]')
        current=nxt
    filters.append(f'[{current}]fade=t=in:st=0:d=0.35,fade=t=out:st=9.5:d=0.5[v]')
    cmd=['ffmpeg','-hide_banner','-loglevel','error','-y',*inputs,'-filter_complex',';'.join(filters),'-map','[v]','-map','6:a','-t','10','-r','12','-c:v','libx264','-preset','veryfast','-crf','30','-pix_fmt','yuv420p','-c:a','aac','-b:a','64k','-movflags','+faststart',str(OUT/'story-ending.mp4')]
    subprocess.run(cmd,check=True)
    print('story-ending.mp4',(OUT/'story-ending.mp4').stat().st_size)

with tempfile.TemporaryDirectory(prefix='story-cutscenes-') as temp:
    scratch=Path(temp)
    import sys
    if '--sample' in sys.argv:
        render_scene(1,SPEC['scenes'][0],'pre',scratch)
    elif '--ending-only' not in sys.argv:
        for i,scene in enumerate(SPEC['scenes'],1):
            render_scene(i,scene,'pre',scratch)
            if i<15:render_scene(i,scene,'post',scratch)
    if '--sample' not in sys.argv:render_ending(scratch)
