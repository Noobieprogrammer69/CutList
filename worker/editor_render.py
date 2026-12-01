"""Bounded-memory, frame-based rendering for the additive Cutlist editor.

The graph is declarative. Paths are resolved by the owning API, never by clients.
Each interval between edit boundaries is rendered separately, keeping the number
of simultaneous decoders bounded by active tracks rather than project length.
"""
import json
import fcntl
import heapq
import math
import os
import shutil
import re
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from fractions import Fraction
from bisect import bisect_left, bisect_right

FPS = 30
# libass sizes fonts against Noto Sans Bold's Win ascent + descent (1519
# units), whereas browser CSS uses its 1000-unit em. Match CSS pixel sizing.
ASS_CSS_FONT_SCALE = 1519 / 1000
FORMATS = "mov,matroska,mp3,wav,flac,ogg,avi,mpeg,mpegts,aac,png_pipe,jpeg_pipe,webp_pipe"
BLOCKS = {
    "caption-pop": {"color": "#FFFFFF", "size": 40, "x": .5, "y": .86},
    "punch-in": {"scale": 1.15},
    "audio-fade": {"seconds": .3},
    "grayscale": {},
    "visual-fade": {"frames": 9},
}
HEX = re.compile(r"#[a-fA-F0-9]{6}\Z")


def number(value, low, high):
    return type(value) in {int, float} and math.isfinite(value) and low <= value <= high


def frame(value, minimum=0):
    return type(value) is int and minimum <= value <= 16 * 3600 * FPS


def validate(project, assets):
    """Reject unsupported graphs rather than quietly producing a different film."""
    if not isinstance(project, dict) or type(project.get("schemaVersion")) is not int or project["schemaVersion"] != 1 or project.get("fps") != FPS:
        raise ValueError("This editor supports project schema 1 at 30 fps.")
    if not isinstance(project.get("name"), str) or not 1 <= len(project["name"].strip()) <= 200:
        raise ValueError("Give the project a name between 1 and 200 characters.")
    if any(type(project.get(k)) is not int or not 64 <= project[k] <= 3840 or project[k] % 2 for k in ("width", "height")):
        raise ValueError("Canvas dimensions must be even numbers between 64 and 3840 pixels.")
    if not isinstance(project.get("background"), str) or not HEX.fullmatch(project["background"]):
        raise ValueError("Use a six-digit hexadecimal background color.")
    unknown = set(project) - {"schemaVersion", "id", "name", "revision", "fps", "width", "height", "background", "assets", "tracks", "createdAt", "updatedAt"}
    if unknown:
        raise ValueError("Unsupported project fields: " + ", ".join(sorted(unknown)))
    tracks = project.get("tracks")
    if not isinstance(tracks, list) or len(tracks) > 16:
        raise ValueError("Use at most 16 tracks in this editor milestone.")
    track_ids, clip_ids, block_ids = set(assets), set(assets), set(assets)
    all_ids = set(assets)
    for track in tracks:
        if not isinstance(track, dict) or track.get("kind") not in {"video", "audio", "text"}:
            raise ValueError("Tracks must be video, audio, or text.")
        if set(track) - {"id", "name", "kind", "locked", "hidden", "muted", "clips", "transitions"}:
            raise ValueError("This editor cannot render the supplied track properties.")
        identifier = track.get("id")
        if not isinstance(identifier, str) or not 1 <= len(identifier) <= 100 or identifier in all_ids:
            raise ValueError("Track IDs must be unique strings.")
        track_ids.add(identifier)
        all_ids.add(identifier)
        if not isinstance(track.get("name"), str) or not 1 <= len(track["name"].strip()) <= 100:
            raise ValueError("Track names must be 1–100 characters.")
        if any(type(track.get(k)) is not bool for k in ("locked", "hidden", "muted")):
            raise ValueError("Track lock, visibility, and mute settings must be boolean.")
        clips = track.get("clips")
        if not isinstance(clips, list) or len(clips) > 1000:
            raise ValueError("Use at most 1,000 clip instances per track.")
        previous = 0
        for clip in sorted(clips, key=lambda c: c.get("startFrame", -1) if isinstance(c, dict) else -1):
            if not isinstance(clip, dict):
                raise ValueError("Invalid clip instance.")
            if set(clip) - {"id", "assetId", "startFrame", "sourceInFrame", "durationFrames", "volume", "transform", "text", "blocks", "textColor", "textSize"}:
                raise ValueError("This editor cannot render the supplied clip properties.")
            identifier = clip.get("id")
            if not isinstance(identifier, str) or not 1 <= len(identifier) <= 100 or identifier in all_ids:
                raise ValueError("Clip IDs must be unique strings.")
            clip_ids.add(identifier)
            all_ids.add(identifier)
            if not frame(clip.get("startFrame")) or not frame(clip.get("durationFrames"), 1) or not frame(clip.get("sourceInFrame")):
                raise ValueError("Clip timing must use nonnegative integer frames and a positive duration.")
            end = clip["startFrame"] + clip["durationFrames"]
            if end > 16 * 3600 * FPS or clip["startFrame"] < previous:
                raise ValueError("Clips on the same track cannot overlap; keep the timeline within 16 hours.")
            previous = end
            transform = clip.get("transform")
            if not isinstance(transform, dict) or set(transform) != {"x", "y", "scale"} or not all(number(transform.get(k), -2, 3) for k in ("x", "y")) or not number(transform.get("scale"), .05, 8):
                raise ValueError("Clip position must be between -2 and 3 and scale between 0.05 and 8.")
            if not number(clip.get("volume"), 0, 1):
                raise ValueError("Clip volume must be between 0 and 1.")
            if track["kind"] == "text":
                if not isinstance(clip.get("text"), str) or not 1 <= len(clip["text"].strip()) <= 2000 or "assetId" in clip or clip["sourceInFrame"] != 0:
                    raise ValueError("Text clips need plain text and cannot reference a media asset.")
            else:
                asset = assets.get(clip.get("assetId"))
                if not asset or (track["kind"] == "audio" and asset["kind"] != "audio") or (track["kind"] == "video" and asset["kind"] not in {"video", "image"}):
                    raise ValueError("A clip references missing media or an incompatible track.")
                if clip.get("sourceInFrame", 0) + clip["durationFrames"] > asset["durationFrames"]:
                    raise ValueError("A source interval extends beyond its recording.")
            if "textColor" in clip and (not isinstance(clip["textColor"], str) or not HEX.fullmatch(clip["textColor"])):
                raise ValueError("Text colors must be six-digit hexadecimal colors.")
            if "textSize" in clip and not number(clip["textSize"], 12, 200):
                raise ValueError("Text size must be between 12 and 200 pixels.")
            blocks = clip.get("blocks")
            if not isinstance(blocks, list) or len(blocks) > 5:
                raise ValueError("Use at most one of each supported block per clip.")
            seen = set()
            for block in blocks:
                if not isinstance(block, dict) or block.get("blockId") not in BLOCKS or (type(block.get("version")) is not int or block["version"] != 1):
                    raise ValueError("Unknown Smart Edit Block or unsupported block version.")
                if set(block) != {"id", "blockId", "version", "parameters"}:
                    raise ValueError("Unsupported Smart Edit Block properties.")
                kind = block["blockId"]
                if kind in seen or not isinstance(block.get("id"), str) or not 1 <= len(block["id"]) <= 100 or block["id"] in all_ids:
                    raise ValueError("Block IDs must be unique; apply each block once per clip.")
                seen.add(kind)
                block_ids.add(block["id"])
                all_ids.add(block["id"])
                params = block.get("parameters")
                if not isinstance(params, dict) or set(params) - set(BLOCKS[kind]):
                    raise ValueError("Unknown block parameters are not supported.")
                p = {**BLOCKS[kind], **params}
                if kind == "caption-pop" and not assets.get(clip.get("assetId"), {}).get("captions"):
                    raise ValueError("Add timed source captions before applying a caption block.")
                if kind == "audio-fade" and not assets.get(clip.get("assetId"), {}).get("hasAudio"):
                    raise ValueError("This source has no audio to fade.")
                if kind == "caption-pop" and (track["kind"] != "video" or assets[clip["assetId"]]["kind"] != "video" or not isinstance(p["color"], str) or not HEX.fullmatch(p["color"]) or not number(p["size"], 12, 200) or not all(number(p[k], 0, 1) for k in ("x", "y"))):
                    raise ValueError("Caption blocks require video and valid color, size, and canvas position.")
                if kind == "punch-in" and (track["kind"] != "video" or not number(p["scale"], 1, 3)):
                    raise ValueError("Punch-in blocks require visual media and scale 1–3.")
                if kind == "grayscale" and track["kind"] != "video":
                    raise ValueError("Grayscale blocks require visual media on a video track.")
                if kind == "visual-fade" and (track["kind"] != "video" or type(p["frames"]) is not int or not 1 <= p["frames"] <= 300):
                    raise ValueError("Visual fade requires visual media and 1–300 integer frames.")
                if kind == "audio-fade" and (track["kind"] == "text" or not number(p["seconds"], .01, 10)):
                    raise ValueError("Audio fade blocks require media and a duration of 0.01–10 seconds.")
    # Validate transitions only after all clip and block IDs are known. Tracks
    # are non-overlapping, so interval searches avoid a clips × transitions scan.
    total_transitions = 0
    for track in tracks:
        transitions = track.get("transitions", [])
        if not isinstance(transitions, list) or len(transitions) > 1000:
            raise ValueError("Use at most 1,000 transitions per track.")
        total_transitions += len(transitions)
    if total_transitions > 10000:
        raise ValueError("Use at most 10,000 transitions per project.")
    if not total_transitions:
        if len(clip_ids) - len(assets) > 10000:
            raise ValueError("Use at most 10,000 clip instances per project.")
        return project
    lower_indexes = []
    for track in tracks:
        if track["kind"] == "video" and not track["hidden"]:
            ordered = sorted(track["clips"], key=lambda clip: clip["startFrame"])
            lower_indexes.append(([clip["startFrame"] for clip in ordered],
                                  [clip["startFrame"] + clip["durationFrames"] for clip in ordered]))
        else:
            lower_indexes.append(None)
    for index, track in enumerate(tracks):
        transitions = track.get("transitions", [])
        if transitions and track["kind"] != "video":
            raise ValueError("Visual dissolves require a video track.")
        clips = {clip["id"]: clip for clip in track["clips"]}
        seams = set()
        for transition in transitions:
            if not isinstance(transition, dict) or set(transition) != {"id", "kind", "version", "fromClipId", "toClipId", "durationFrames"}:
                raise ValueError("Unsupported transition properties.")
            identifier = transition["id"]
            if not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", identifier) or identifier in all_ids:
                raise ValueError("Transition IDs must be unique and use ASCII letters, digits, underscores, or hyphens.")
            all_ids.add(identifier)
            if transition["kind"] != "cross-dissolve" or not number(transition["version"], 1, 1):
                raise ValueError("Unknown transition or unsupported transition version.")
            duration = transition["durationFrames"]
            if not number(duration, 1, 300) or not float(duration).is_integer():
                raise ValueError("A visual dissolve must last 1–300 whole frames.")
            a_id, b_id = transition["fromClipId"], transition["toClipId"]
            if not isinstance(a_id, str) or not isinstance(b_id, str) or a_id == b_id or a_id not in clips or b_id not in clips:
                raise ValueError("A visual dissolve must reference two clips on the same track.")
            a, b = clips[a_id], clips[b_id]
            seam = a["startFrame"] + a["durationFrames"]
            if seam != b["startFrame"] or duration > a["durationFrames"]:
                raise ValueError("A visual dissolve requires adjacent clips and enough outgoing frames.")
            if (a_id, b_id) in seams:
                raise ValueError("Use at most one visual dissolve at a clip boundary.")
            seams.add((a_id, b_id))
            incoming = assets[b["assetId"]]
            if incoming["kind"] != "image" and b["sourceInFrame"] < duration:
                raise ValueError("The incoming clip needs earlier source frames for this visual dissolve.")
            if any(block["blockId"] == "visual-fade" for block in b["blocks"]):
                raise ValueError("Remove the incoming visual fade before adding a visual dissolve.")
            # Flattening against the project background is safe only with no
            # lower visible video intersecting this transition interval.
            if not track["hidden"]:
                for lower in lower_indexes[:index]:
                    if lower is not None:
                        starts, ends = lower
                        candidate = bisect_left(starts, seam) - 1
                        if candidate >= 0 and ends[candidate] > seam - duration:
                            raise ValueError("A visual dissolve cannot cover another visible video layer below it. Move or hide the lower footage first.")
    if len(clip_ids) - len(assets) > 10000:
        raise ValueError("Use at most 10,000 clip instances per project.")
    return project


def probe(path, name):
    try:
        process = subprocess.run(["ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS, "-show_format", "-show_streams", "-of", "json", str(path)], capture_output=True, timeout=30)
        if process.returncode:
            raise ValueError("This format cannot be decoded. Re-export as H.264/AAC MP4, WebM, WAV/MP3, PNG, JPEG, or WebP.")
        info = json.loads(process.stdout)
        streams = info.get("streams", [])
        video = next((s for s in streams if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")), None)
        audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
        image = info.get("format", {}).get("format_name") in {"png_pipe", "jpeg_pipe", "webp_pipe", "image2"}
        if not video and not audio:
            raise ValueError("No readable video, image, or audio stream was found.")
        duration = float((video or audio or {}).get("duration") or info.get("format", {}).get("duration") or 0)
        if not image and (not math.isfinite(duration) or not 0 < duration <= 16 * 3600):
            raise ValueError("Recordings must have a readable duration of no more than 16 hours.")
        if video and (not video.get("width") or not video.get("height") or video["width"] * video["height"] > 7680 * 4320):
            raise ValueError("Visual media larger than 8K is outside this laptop editor's decoding limit. Import a smaller proxy.")
        dimensions = {}
        if video:
            try:
                sar = float(Fraction(video.get("sample_aspect_ratio", "1:1").replace(":", "/")))
            except (ValueError, ZeroDivisionError):
                sar = 1.0
            rotation = next((float(item["rotation"]) for item in video.get("side_data_list", []) if "rotation" in item), float(video.get("tags", {}).get("rotate", 0)))
            if not math.isfinite(rotation) or abs(rotation / 90 - round(rotation / 90)) > .0001 or not .125 <= sar <= 8:
                raise ValueError("This recording uses an unsupported rotation or pixel aspect ratio. Re-export with square pixels and baked-in orientation.")
            display_width, display_height = max(1, round(video["width"] * sar)), int(video["height"])
            if round(rotation / 90) % 2:
                display_width, display_height = display_height, display_width
            if max(display_width, display_height) > 32768:
                raise ValueError("The recording's display dimensions exceed the local editor limit. Re-export a smaller square-pixel recording.")
            dimensions = {"width": display_width, "height": display_height}
        check_command = ["ffmpeg", "-v", "error", "-nostdin", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS, "-i", str(path)]
        # ffprobe reports encoded dimensions, while FFmpeg and browsers both
        # apply still-image EXIF rotation when decoding. Ask the same decoder
        # used by export for its first displayed frame's dimensions. Framehash
        # has a small, bounded text output and does not write a decoded image.
        check_command += (["-map", "0:v:0", "-frames:v", "1", "-threads", "1", "-f", "framehash", "-"] if image
                          else ["-t", "0.1", "-f", "null", "-"])
        check = subprocess.run(check_command, capture_output=True, timeout=30)
        if check.returncode:
            raise ValueError("The file header is readable but its media cannot be decoded. Re-export as H.264/AAC MP4 or WAV.")
        if image:
            match = re.search(rb"(?m)^#dimensions 0: (\d+)x(\d+)\s*$", check.stdout)
            if not match:
                raise ValueError("Could not determine the decoded image dimensions. Re-export it as a PNG or JPEG and try again.")
            width, height = map(int, match.groups())
            if not 0 < width <= 32768 or not 0 < height <= 32768 or width * height > 7680 * 4320:
                raise ValueError("The decoded image exceeds the local editor's size limit. Re-export a smaller image.")
            dimensions = {"width": width, "height": height}
        format_name = info.get("format", {}).get("format_name", "")
        mime = {"png_pipe": "image/png", "jpeg_pipe": "image/jpeg", "webp_pipe": "image/webp", "mp3": "audio/mpeg", "wav": "audio/wav", "flac": "audio/flac", "ogg": "audio/ogg", "matroska,webm": "video/webm" if video else "audio/webm"}.get(format_name, "video/mp4" if video else "audio/mp4")
        return {"mimeType": mime, "name": name, "kind": "image" if image else "video" if video else "audio", "durationFrames": 16 * 3600 * FPS if image else max(1, math.floor(duration * FPS + .0001)), "hasAudio": bool(audio), **dimensions, "captions": []}
    except FileNotFoundError:
        raise ValueError("FFmpeg and FFprobe are required. On Omarchy: sudo pacman -S ffmpeg") from None
    except subprocess.TimeoutExpired:
        raise ValueError("Media decoding timed out. The file may be damaged; try re-exporting it.") from None


def params(clip, kind):
    block = next((b for b in clip.get("blocks", []) if b["blockId"] == kind), None)
    return {**BLOCKS[kind], **block["parameters"]} if block else None


def refresh_image_dimensions(project, assets, check=lambda: None):
    """Correct old asset metadata in memory without altering saved projects."""
    images = {clip["assetId"] for track in project["tracks"] if not track["hidden"] and track["kind"] == "video"
              for clip in track["clips"] if assets[clip["assetId"]]["kind"] == "image"}
    if not images:
        return assets
    refreshed = dict(assets)
    for identifier in images:
        check()
        asset = assets[identifier]
        current = probe(asset["path"], asset.get("name", "image"))
        check()
        if current["kind"] != "image":
            raise ValueError("A saved image is missing or has changed. Re-import it before exporting.")
        refreshed[identifier] = {**asset, "width": current["width"], "height": current["height"]}
    return refreshed


def ass_stamp(seconds):
    cs = max(0, round(seconds * 100))
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def ass_frame_stamp(frames):
    # ASS has centisecond events. Floor in integer arithmetic so a 30 fps frame
    # boundary is represented after the preceding frame and at/before this one;
    # nearest rounding can otherwise keep the old winner for one extra frame.
    return ass_stamp((frames * 100 // FPS) / 100)


def ass_escape(text):
    """Encode untrusted plain text using the libass convention used by FFmpeg.

    Escaping opening braces prevents ASS override injection. A word joiner after
    each literal backslash prevents it from becoming an ASS newline or command.
    The empty override following an escaped brace avoids libass parsing ambiguity.
    """
    result = []
    for index, char in enumerate(text):
        if char == "\\":
            result.append("\\")
            if index + 1 == len(text) or text[index + 1] != "\u2060":
                result.append("\u2060")
        elif char == "{":
            result.append("\\{{}")
        elif char == "\n":
            result.append("\\N")
        elif char != "\r":
            result.append(char)
    return "".join(result)


def ass_color(value):
    return "&H00" + value[5:7] + value[3:5] + value[1:3] + "&"


class CaptionLookup:
    """Disjoint SOURCE-frame winners with the preview's original-array priority.

    A sweep visits each cue boundary once; a lazy heap retains the lowest active
    original position. Construction is O(n log n), with at most 2n - 1 spans.
    Range queries skip past finished spans in O(log n + returned spans). Cue
    objects stay untouched, including their onset for animation after occlusion.
    Instances belong to one render job, never a global private-media cache.
    """
    def __init__(self, captions):
        events = sorted((boundary, position) for position, cue in enumerate(captions)
                        if cue["startFrame"] < cue["endFrame"]
                        for boundary in (cue["startFrame"], cue["endFrame"]))
        spans, heap = [], []
        previous, winner = None, None
        cursor = 0
        while cursor < len(events):
            boundary = events[cursor][0]
            if winner is not None and previous < boundary:
                cue = captions[winner]
                if spans and spans[-1][1] == previous and spans[-1][2] is cue:
                    spans[-1] = (spans[-1][0], boundary, cue)
                else:
                    spans.append((previous, boundary, cue))
            while cursor < len(events) and events[cursor][0] == boundary:
                position = events[cursor][1]
                if captions[position]["startFrame"] == boundary:
                    heapq.heappush(heap, position)
                cursor += 1
            while heap and captions[heap[0]]["endFrame"] <= boundary:
                heapq.heappop(heap)
            previous, winner = boundary, heap[0] if heap else None
        self.spans = tuple(spans)
        self.ends = tuple(span[1] for span in spans)

    def between(self, start, end):
        """Yield intersecting half-open spans; do not scan the whole source."""
        if start >= end:
            return
        position = bisect_right(self.ends, start)
        while position < len(self.spans):
            span = self.spans[position]
            if span[0] >= end:
                break
            yield span
            position += 1


def subtitles(project, active, assets, start, end, caption_lookups=None):
    # Direct callers get an isolated lookup; render shares it across its sections
    # and reused source ranges, then releases all derived data with the job.
    if caption_lookups is None:
        caption_lookups = {}
    w, h = project["width"], project["height"]
    lines = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {w}", f"PlayResY: {h}", "WrapStyle: 1", "[V4+ Styles]", "Format: Name,Fontname,Fontsize,Bold,Italic,PrimaryColour,OutlineColour,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV", f"Style: Default,Noto Sans,40,-1,0,&H00FFFFFF,&H00000000,1,2,0,5,{round(w * .075)},{round(w * .075)},12", "[Events]", "Format: Layer,Start,End,Style,Text"]
    ordered = [v for v in active if v[0]["kind"] != "text"] + [v for v in active if v[0]["kind"] == "text"]
    for layer, (track, clip) in enumerate(ordered):
        if track["kind"] == "text":
            t = clip["transform"]
            tags = f"\\an5\\pos({t['x'] * w:.3f},{t['y'] * h:.3f})\\fs{clip.get('textSize', 40) * t['scale'] * ASS_CSS_FONT_SCALE:.3f}\\c{ass_color(clip.get('textColor', '#FFFFFF'))}"
            lines.append(f"Dialogue: {layer},0:00:00.00,{ass_stamp((end - start) / FPS)},Default,{{{tags}}}{ass_escape(clip['text'])}")
        p = params(clip, "caption-pop")
        if not p:
            continue
        asset_id = clip["assetId"]
        if asset_id not in caption_lookups:
            caption_lookups[asset_id] = CaptionLookup(assets[asset_id].get("captions", []))
        source_start = clip["sourceInFrame"] + max(start - clip["startFrame"], 0)
        source_end = clip["sourceInFrame"] + min(end - clip["startFrame"], clip["durationFrames"])
        for a, b, cue in caption_lookups[asset_id].between(source_start, source_end):
            a = clip["startFrame"] + max(a, source_start) - clip["sourceInFrame"]
            b = clip["startFrame"] + min(b, source_end) - clip["sourceInFrame"]
            onset = clip["startFrame"] + max(cue["startFrame"] - clip["sourceInFrame"], 0)
            elapsed = (a - onset) / FPS
            initial = 100 + min(1, elapsed / .12) * 6
            remaining = max(0, round((.12 - elapsed) * 1000))
            tags = f"\\an5\\pos({p['x'] * w:.3f},{p['y'] * h:.3f})\\fs{p['size'] * ASS_CSS_FONT_SCALE:.3f}\\c{ass_color(p['color'])}\\fscx{initial:.3f}\\fscy{initial:.3f}"
            if remaining:
                tags += f"\\t(0,{remaining},\\fscx106\\fscy106)"
            lines.append(f"Dialogue: {layer},{ass_frame_stamp(a - start)},{ass_frame_stamp(b - start)},Default,{{{tags}}}{ass_escape(cue['text'])}")
    return "\n".join(lines) + "\n"


def run(command, progress=None, duration=0, check=lambda: None, cwd=None, lease=None):
    """Drain progress; bound hung decoders and stop only our owned process."""
    check()
    with tempfile.TemporaryFile() as errors:
        process = subprocess.Popen(command + ["-progress", "pipe:1", "-nostats"], stdout=subprocess.PIPE, stderr=errors, text=True, cwd=cwd, pass_fds=() if lease is None else (lease,))
        finished, aborted = threading.Event(), []
        deadline = time.monotonic() + min(6 * 3600, max(120, duration * 60))
        def watch():
            while not finished.wait(.25):
                try:
                    check()
                    if time.monotonic() > deadline:
                        raise TimeoutError("Rendering exceeded the local time limit. Shorten the edit or reduce its output dimensions.")
                except Exception as error:
                    aborted.append(error)
                    if process.poll() is None:
                        process.terminate()
                        if not finished.wait(3) and process.poll() is None:
                            process.kill()
                    return
        watcher = threading.Thread(target=watch, daemon=True, name="cutlist-render-watch")
        watcher.start()
        try:
            for line in process.stdout:
                if progress and line.startswith("out_time_us=") and duration:
                    try:
                        progress(min(1, int(line.split("=", 1)[1]) / 1_000_000 / duration))
                    except ValueError:
                        pass
            code = process.wait()
            if aborted:
                raise aborted[0]
            check()
            if code:
                errors.seek(0)
                diagnostic = errors.read(4000).decode(errors="replace")
                raise ValueError("FFmpeg could not render this edit. Check that source media is readable and disk space is available. " + diagnostic[-1200:])
        except BaseException:
            if process.poll() is None:
                process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
            raise
        finally:
            finished.set()
            process.stdout.close()
            watcher.join(timeout=1)


def validate_scaled_title_exports(project):
    """Reject scaled titles whose browser wrapping cannot be preserved by ASS.

    CSS wraps within 85% of the canvas, then scales the laid-out element. ASS
    wraps after scaling. For printable ASCII in bundled Noto Sans Bold, each
    glyph advances less than one em; 1.05 em per character is a conservative
    bound including shaping/rounding headroom. Thus passing lines cannot wrap
    in either layout. Other scripts need font shaping before they can be
    bounded safely. This check is export-only: project edits remain savable.
    """
    for track in project["tracks"]:
        if track["hidden"] or track["kind"] != "text":
            continue
        for clip in track["clips"]:
            scale = clip["transform"]["scale"]
            if math.isclose(scale, 1, rel_tol=0, abs_tol=1e-9):
                continue
            text = clip["text"]
            if any(char != "\n" and not " " <= char <= "~" for char in text):
                raise ValueError("This scaled title may wrap differently in the exported video. Set its scale to 100% or use printable ASCII text, then export again.")
            bound = max(map(len, text.split("\n")), default=0) * clip.get("textSize", 40) * max(1, scale) * 1.05
            if bound > project["width"] * .85:
                raise ValueError("This scaled title may wrap differently in the exported video. Set its scale to 100%, shorten the title, or reduce its text size, then export again.")


def render(project, assets, output, progress=lambda value, message: None, check=lambda: None, *, _experimental_transitions=False):
    """Render originals in bounded active-clip intervals, then losslessly join."""
    check()
    validate(project, assets)
    if any(track.get("transitions") for track in project["tracks"]) and not _experimental_transitions:
        raise ValueError("Visual dissolves are not available for export yet. Remove them before exporting.")
    assets = refresh_image_dimensions(project, assets, check)
    validate_scaled_title_exports(project)
    visible = [(t, c) for t in project["tracks"] if not t["hidden"] for c in t["clips"]]
    if not visible:
        raise ValueError("Add visible footage, audio, or text to the timeline before exporting.")
    length = max(c["startFrame"] + c["durationFrames"] for t in project["tracks"] for c in t["clips"])
    transitions = {}
    for track in project["tracks"]:
        if track["hidden"]:
            continue
        clips = {clip["id"]: clip for clip in track["clips"]}
        for transition in track.get("transitions", []):
            a, b = clips[transition["fromClipId"]], clips[transition["toClipId"]]
            duration = int(transition["durationFrames"])
            seam = b["startFrame"]
            transitions[(track["id"], a["id"])] = (b, seam - duration, seam, duration)
    edges = sorted({0, length, *(v for t, c in visible for v in (c["startFrame"], c["startFrame"] + c["durationFrames"])),
                    *(entry[1] for entry in transitions.values())})
    caption_lookups = {}
    output = Path(output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="cutlist-render-", dir=output.parent) as temporary:
        work = Path(temporary)
        # Children inherit this open file description. A hard-killed worker
        # cannot make a still-running FFmpeg child appear idle to recovery.
        with (work / "render.lock").open("w") as lease:
            fcntl.flock(lease.fileno(), fcntl.LOCK_EX)
            lease.write("cutlist editor render lease v1\n")
            lease.flush()
            fonts = work / "fonts"
            fonts.mkdir()
            for font in (Path(__file__).resolve().parent.parent / "public" / "fonts").glob("*.ttf"):
                try:
                    os.link(font, fonts / font.name)
                except OSError:
                    shutil.copyfile(font, fonts / font.name)
            parts = []
            for section, (start, end) in enumerate(zip(edges, edges[1:])):
                check()
                active = [(t, c) for t, c in visible if c["startFrame"] <= start < c["startFrame"] + c["durationFrames"]]
                media = []
                for track, clip in active:
                    if track["kind"] == "text":
                        continue
                    media.append((track, clip, None))
                    transition = transitions.get((track["id"], clip["id"]))
                    if transition and transition[1] <= start < transition[2]:
                        # Decode the incoming picture as a visual-only pre-roll.
                        # Its captions/audio still start at the normal seam.
                        media.append((track, transition[0], transition))
                if len(media) > 8:
                    raise ValueError("This laptop editor supports at most eight simultaneous media clips. Reduce overlapping layers.")
                seconds = (end - start) / FPS
                command = ["ffmpeg", "-hide_banner", "-v", "error", "-nostdin", "-y", "-threads", "1", "-filter_complex_threads", "1"]
                offsets = []
                for track, clip, transition in media:
                    asset = assets[clip["assetId"]]
                    if asset["kind"] == "image":
                        offsets.append(0)
                        command += ["-loop", "1"]
                    else:
                        source_frame = clip["sourceInFrame"] + start - clip["startFrame"]
                        # Decode from a nearby earlier keyframe, preserving the
                        # picture that spans the in-point. Seeking exactly to an
                        # in-between timestamp discards that picture altogether.
                        seek_seconds = max(0, source_frame // FPS - 2)
                        offsets.append(source_frame - seek_seconds * FPS)
                        command += ["-noaccurate_seek", "-ss", str(seek_seconds)]
                    command += ["-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS, "-i", str(asset["path"])]
                filters = [f"color=c={project['background']}:s={project['width']}x{project['height']}:r={FPS}:d={seconds:.9f}[base]", f"anullsrc=r=48000:cl=stereo,atrim=duration={seconds:.9f}[silence]"]
                picture, audios = "base", ["silence"]
                scaled_pixels = 0
                for index, (track, clip, transition) in enumerate(media):
                    asset = assets[clip["assetId"]]
                    if track["kind"] == "video":
                        transform = clip["transform"]
                        zoom = (params(clip, "punch-in") or {}).get("scale", 1)
                        factor = min(project["width"] / asset["width"], project["height"] / asset["height"]) * transform["scale"] * zoom
                        width = max(2, round(asset["width"] * factor / 2) * 2)
                        height = max(2, round(asset["height"] * factor / 2) * 2)
                        scaled_pixels += width * height
                        if transition is not None:
                            # The flattened incoming branch allocates one more
                            # full-canvas frame in addition to the source.
                            scaled_pixels += project["width"] * project["height"]
                        if scaled_pixels > 3840 * 2160 * 3:
                            raise ValueError("This zoom exceeds the local renderer's memory bound. Reduce scale or canvas resolution.")
                        # Anchor the conversion to the coarse seek's time origin.
                        # Convert before trimming so frames spanning the in-point
                        # can survive fractional-rate and variable-rate sources.
                        offset = offsets[index]
                        # CSS grayscale(1) is a luminance matrix in sRGB. Apply
                        # it per visual layer, preserving alpha before overlay;
                        # captions and unrelated tracks stay in their own colors.
                        gray = ",format=rgba,colorchannelmixer=rr=.2126:rg=.7152:rb=.0722:gr=.2126:gg=.7152:gb=.0722:br=.2126:bg=.7152:bb=.0722" if params(clip, "grayscale") is not None else ""
                        visual_fade = params(clip, "visual-fade")
                        if visual_fade is not None:
                            # The preview samples opacity halfway through each
                            # project frame. Preserve that half-frame in a 90kHz
                            # timebase; the native 30fps base would round it off.
                            # Offset by clip-relative section start so a cut in
                            # another track cannot restart this clip's animation.
                            fade_frames = min(visual_fade["frames"], clip["durationFrames"] / 2)
                            fade_seconds = fade_frames / FPS
                            fade_out_start = 1 + (clip["durationFrames"] - fade_frames) / FPS
                            section_offset = start - clip["startFrame"]
                            # Alpha-only fades multiply existing source alpha.
                            # The base picture, subtitles and audio are untouched.
                            visual_filter = (",format=rgba,settb=1/90000,"
                                             f"setpts=PTS+{90000 + section_offset * 3000 + 1500},"
                                             f"fade=t=in:st=1:d={fade_seconds:.9f}:alpha=1,"
                                             f"fade=t=out:st={fade_out_start:.9f}:d={fade_seconds:.9f}:alpha=1,"
                                             "setpts=PTS-STARTPTS")
                        else:
                            visual_filter = ""
                        filters.append(f"[{index}:v]fps={FPS}:start_time=0:round=up,trim=start_frame={offset}:end_frame={offset + end - start},setpts=PTS-STARTPTS,scale={width}:{height}:flags=lanczos,setsar=1{gray}{visual_filter}[v{index}]")
                        x = transform['x'] * project['width'] - width / 2
                        y = transform['y'] * project['height'] - height / 2
                        if transition is not None:
                            # Validation excludes lower visible visual clips in
                            # this interval. Flatten incoming media against the
                            # project background first, then fade this opaque
                            # canvas over the outgoing composite. This handles
                            # transparent/letterboxed media without dark halos.
                            _, fade_start, _, fade_frames = transition
                            shift = 90000 + (start - fade_start) * 3000 + 1500
                            filters += [f"color=c={project['background']}:s={project['width']}x{project['height']}:r={FPS}:d={seconds:.9f}[tb{index}]",
                                        f"[tb{index}][v{index}]overlay=x={x:.6f}:y={y:.6f}:eof_action=pass:shortest=0[flat{index}]",
                                        f"[flat{index}]format=rgba,settb=1/90000,setpts=PTS+{shift},fade=t=in:st=1:d={fade_frames / FPS:.9f}:alpha=1,setpts=PTS-STARTPTS[mix{index}]",
                                        f"[{picture}][mix{index}]overlay=eof_action=pass:shortest=0[p{index}]"]
                        else:
                            filters.append(f"[{picture}][v{index}]overlay=x={x:.6f}:y={y:.6f}:eof_action=pass:shortest=0[p{index}]")
                        picture = f"p{index}"
                    if transition is None and asset["hasAudio"] and not track["muted"] and clip.get("volume", 1):
                        gain = str(clip.get("volume", 1))
                        fade = params(clip, "audio-fade")
                        if fade:
                            offset = (start - clip["startFrame"]) / FPS
                            duration = clip["durationFrames"] / FPS
                            f = min(fade["seconds"], duration / 2)
                            gain += f"*min(1,max(0,(t+{offset:.9f})/{f}))*min(1,max(0,({duration - offset:.9f}-t)/{f}))"
                        # Keep source-relative packet timestamps after trimming.
                        # Resetting the first packet to zero advances audio when
                        # its stream starts later than the picture. Pad the gap
                        # with silence before mixing against the section base.
                        audio_start = offsets[index] / FPS
                        filters.append(f"[{index}:a]atrim=start={audio_start:.9f}:duration={seconds:.9f},asetpts=PTS-{audio_start:.9f}/TB,aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,volume='{gain}':eval=frame[a{index}]")
                        audios.append(f"a{index}")
                subtitle = work / f"captions-{section}.ass"
                subtitle.write_text(subtitles(project, active, assets, start, end, caption_lookups))
                # Relative generated names avoid filter injection/escaping even if the
                # user's data directory contains apostrophes, colons or brackets.
                filters += [f"[{picture}]ass=filename={subtitle.name}:fontsdir=fonts,format=yuv420p[outv]", "".join(f"[{a}]" for a in audios) + f"amix=inputs={len(audios)}:normalize=0:duration=first[outa]"]
                part = work / f"part-{section:05d}.mov"
                command += ["-filter_complex", ";".join(filters), "-map", "[outv]", "-map", "[outa]", "-t", f"{seconds:.9f}", "-frames:v", str(end - start), "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-threads", "2", "-c:a", "pcm_s16le", "-video_track_timescale", "90000", str(part)]
                run(command, lambda fraction: progress(int((start + fraction * (end - start)) / length * 95), f"Rendering section {section + 1} of {len(edges) - 1}"), seconds, check, cwd=work, lease=lease.fileno())
                parts.append(part)
            listing = work / "parts.txt"
            listing.write_text("\n".join(f"file '{part.name}'" for part in parts))
            staged = output.with_suffix(".partial.mp4")
            try:
                progress(97, "Joining rendered sections")
                run(["ffmpeg", "-hide_banner", "-v", "error", "-nostdin", "-y", "-f", "concat", "-safe", "1", "-i", str(listing), "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", f"{length / FPS:.9f}", "-movflags", "+faststart", str(staged)], duration=length / FPS, check=check, cwd=work, lease=lease.fileno())
                staged.replace(output)
            finally:
                staged.unlink(missing_ok=True)
    progress(100, "Export ready")
