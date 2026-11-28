#!/usr/bin/env python3
"""Replace the original robotic narration with recorded natural English male voice lines.

Video and subtitles are copied from the verified, unreleased competition artifact.
Only the audio track is replaced. All speech is tied to the original SRT timestamps.
Generated voice lines belong to the ATLAS competition project; no secrets are used.
"""
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.request

VOICE_URLS = [
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/34065773-a5c1-4fa7-ac54-71c73b5005e3.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/8a9d5ceb-3377-4b75-a37b-e98e2f0fcb5c.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/d2092d55-ce63-49d9-892b-f045a2c5b607.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/861f3c50-7fc8-4cad-a7fd-ff3a11450e01.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/e56ae27e-8df6-4d0c-b8e0-20cbf97ea45e.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/a3f871ff-55b4-4cc2-9040-cd493399e85d.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/9de6d021-3f22-4672-af47-05c69fdd65ff.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/95700183-4480-45a5-9363-8513cbfa7387.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/8c6f7aa6-188d-4d8d-b63c-08fe0fce0386.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/50c3d44f-d184-4063-a513-c47335755b76.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/e0909f1f-0a5e-4604-84f5-2f92d975df34.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/ff36e295-2072-463c-a3e5-f63d6ad04c90.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/69998850-0a94-4a04-b2fb-85ee31deda19.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/4adc764b-55a1-4f90-8f4c-a38cbc05fa10.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/b4ebfc49-17e8-484d-8f78-afa80822e714.mp3",
  "https://assets.vidiq.com/voiceovers/a222ab9b-d4cd-4880-848f-c054f163dedd/d574435e-79b5-4b75-a670-588857266216.mp3"
]
BASE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "test-results/atlas-natural")
BASE.mkdir(parents=True, exist_ok=True)
SOURCE = BASE / "atlas-demo.mp4"
CAPTIONS = BASE / "demo.srt"
OUTPUT = BASE / "ATLAS_AI_Natural_Male_Voice_FINAL.mp4"

def run(args):
    print("+", " ".join(map(str, args[:10])), flush=True)
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout

def stamp_seconds(s):
    h, m, rest = s.split(":")
    sec, ms = rest.split(",")
    return int(h)*3600+int(m)*60+int(sec)+int(ms)/1000

if not SOURCE.is_file() or not CAPTIONS.is_file():
    raise SystemExit("Source video/subtitles missing. Download previous validated artifact first.")

times = re.findall(r"^(\\d{2}:\\d{2}:\\d{2},\\d{3}) --> ", CAPTIONS.read_text(), re.M)
if len(times) != len(VOICE_URLS):
    raise SystemExit(f"SRT has {len(times)} cues; expected {len(VOICE_URLS)}")
starts = [stamp_seconds(t) for t in times]
for i, url in enumerate(VOICE_URLS):
    dest = BASE / f"voice-{i:02d}.mp3"
    if dest.is_file() and dest.stat().st_size > 1500:
        continue
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 ATLAS/1.0"})
            with urllib.request.urlopen(req, timeout=25) as response:
                data = response.read()
            if len(data) < 1500 or data[:3] != b"ID3" and data[:2] != b"\\xff\\xfb":
                raise ValueError(f"Downloaded data is not recognized MP3: {len(data)} bytes")
            dest.write_bytes(data)
            break
        except Exception as e:
            if attempt == 2:
                raise
            print(f"Voice {i+1} download retry: {type(e).__name__}", flush=True)
            time.sleep(attempt+2)
    duration = float(json.loads(run(["ffprobe","-v","error","-show_entries","format=duration","-of","json",str(dest)]))["format"]["duration"])
    if i+1 < len(starts) and starts[i]+duration > starts[i+1]-0.12:
        raise SystemExit(f"Voice cue {i+1} extends into next cue; refusing overlapping narrations.")

inputs = ["-i", str(SOURCE)]
for i in range(len(VOICE_URLS)):
    inputs.extend(["-i", str(BASE / f"voice-{i:02d}.mp3")])
filters = []
for i, start in enumerate(starts):
    delay = round(start*1000)
    filters.append(f"[{i+1}:a]aresample=48000,adelay={delay}:all=1[a{i}]")
filters.append("".join(f"[a{i}]" for i in range(len(VOICE_URLS))) +
               f"amix=inputs={len(VOICE_URLS)}:duration=longest:normalize=0," +
               "alimiter=limit=0.95,aresample=48000[natural]")
command = ["ffmpeg","-y","-hide_banner","-loglevel","warning",*inputs,
           "-filter_complex",";".join(filters),
           "-map","0:v:0","-map","[natural]","-map","0:s:0?",
           "-c:v","copy","-c:a","aac","-b:a","192k","-c:s","copy",
           "-metadata:s:a:0","language=eng","-movflags","+faststart",str(OUTPUT)]
run(command)
info=json.loads(run(["ffprobe","-v","error","-show_entries","format=duration",
                     "-show_entries","stream=codec_type","-of","json",str(OUTPUT)]))
duration=float(info["format"]["duration"])
types={s["codec_type"] for s in info["streams"]}
if not (120<=duration<=240 and {"audio","video","subtitle"}<=types):
    raise SystemExit(f"Bad final video metadata: {duration}s {types}")
run(["ffmpeg","-v","error","-i",str(OUTPUT),"-f","null","-"])
metadata={"durationSeconds":duration,"streams":sorted(types),"voice":"Roger — natural English male",
          "voiceCues":len(VOICE_URLS),"originalVideoUnchanged":True}
(BASE/"final-media-check.json").write_text(json.dumps(metadata,indent=2)+"\\n")
print("PASS: natural English male narration replaced; source video and subtitles preserved",flush=True)
