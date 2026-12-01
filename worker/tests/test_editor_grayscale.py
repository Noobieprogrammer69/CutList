"""Grayscale validation and real render checks, using only synthetic media.

Pixel comparisons use optional OpenCV; the render remains tested with the
bundled FFmpeg pipeline. Colors allow codec/color conversion rounding.
"""
import copy
import hashlib
import struct
import subprocess
import tempfile
import unittest
import zlib
from pathlib import Path

try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None

from worker import editor_render

ROOT = Path(__file__).resolve().parents[2]

def track(identifier, kind, clips):
    return {"id": identifier, "name": identifier, "kind": kind, "locked": False,
            "hidden": False, "muted": False, "clips": clips}

def block(identifier="gray", **overrides):
    return {"id": identifier, "blockId": "grayscale", "version": 1, "parameters": {}, **overrides}

def clip(asset_id="source", blocks=None):
    return {"id": "clip", "assetId": asset_id, "startFrame": 0, "sourceInFrame": 0,
            "durationFrames": 30, "volume": 1, "transform": {"x": .5, "y": .5, "scale": 1},
            "blocks": blocks if blocks is not None else [block()]}

def project(clips, kind="video"):
    return {"id": "gray-project", "schemaVersion": 1, "name": "Grayscale", "revision": 0,
            "fps": 30, "width": 320, "height": 180, "background": "#00FFFF", "assets": [],
            "tracks": [track("main", kind, clips)]}

def png(path):
    # 160x90 generated RGBA: opaque red/green/blue quadrants and half-alpha red.
    def chunk(kind, value):
        return struct.pack(">I", len(value)) + kind + value + struct.pack(">I", zlib.crc32(kind + value) & 0xffffffff)
    rows = []
    for y in range(90):
        row = bytearray([0])
        for x in range(160):
            rgba = (255, 0, 0, 255) if y < 45 and x < 80 else ((0, 255, 0, 255) if y < 45 else ((0, 0, 255, 255) if x < 80 else (255, 0, 0, 128)))
            row.extend(rgba)
        rows.append(row)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 160, 90, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b""))

class GrayscaleValidation(unittest.TestCase):
    def test_accepts_visual_assets_and_rejects_untrusted_blocks(self):
        for kind in ("video", "image"):
            asset = {"kind": kind, "durationFrames": 30, "hasAudio": True, "captions": [{"text":"hello","startFrame":0,"endFrame":30}]}
            assets = {"source": asset}
            graph = project([clip(blocks=[block(), {"id":"zoom","blockId":"punch-in","version":1,"parameters":{}},
                {"id":"cap","blockId":"caption-pop","version":1,"parameters":{}}, {"id":"fade","blockId":"audio-fade","version":1,"parameters":{}}])])
            if kind == "image":
                graph["tracks"][0]["clips"][0]["blocks"] = [block()]
            editor_render.validate(graph, assets)
            for invalid in [block(parameters={"expression":"system('bad')"}), block(version=True), block(version=2),
                            block(blockId="unknown"), block(identifier="dup"), block(extra="bad")]:
                broken = copy.deepcopy(graph)
                broken["tracks"][0]["clips"][0]["blocks"] = [invalid] if invalid.get("id") != "dup" else [block(), invalid]
                with self.subTest(kind=kind, invalid=invalid), self.assertRaises(ValueError):
                    editor_render.validate(broken, assets)
        audio = {"source": {"kind":"audio", "durationFrames":30,"hasAudio":True,"captions":[]}}
        with self.assertRaisesRegex(ValueError, "Grayscale"):
            editor_render.validate(project([clip()], "audio"), audio)
        text = {"id":"title","text":"title","startFrame":0,"sourceInFrame":0,"durationFrames":30,"volume":0,
                "transform":{"x":.5,"y":.5,"scale":1},"blocks":[block()]}
        with self.assertRaisesRegex(ValueError, "Grayscale"):
            editor_render.validate(project([text], "text"), {})

@unittest.skipUnless(cv2 is not None, "OpenCV is required for the optional pixel render check")
class GrayscalePixels(unittest.TestCase):
    def test_rgba_image_css_luminance_and_transparency(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)/"source.png"; png(source)
            before = hashlib.sha256(source.read_bytes()).digest()
            asset = {"id":"source", **editor_render.probe(source,"synthetic.png"), "path":str(source)}
            output = Path(directory)/"output.mp4"
            editor_render.render(project([clip()]), {"source":asset}, output)
            capture=cv2.VideoCapture(str(output)); ok, image=capture.read(); capture.release(); self.assertTrue(ok)
            # Compare against CSS grayscale's sRGB weights and source-over alpha.
            # H.264/YUV conversion and chroma rounding get a 10/255 tolerance.
            for (x,y), expected in [((40,40),(54,54,54)),((240,40),(182,182,182)),
                                     ((40,140),(18,18,18)),((240,140),(27,155,155))]:
                actual=image[y,x][::-1].astype(int)
                self.assertTrue(np.all(np.abs(actual - expected) <= 10), f"{x},{y}: {actual} vs {expected}")
            self.assertEqual(hashlib.sha256(source.read_bytes()).digest(), before)

    def test_video_gray_zoom_captions_and_audio_remain_distinct(self):
        source = ROOT/"worker/tests/fixtures/synthetic-delayed-audio.mp4"
        asset = {"id":"source", **editor_render.probe(source,"synthetic.mp4"), "path":str(source),
                 "captions":[{"startFrame":0,"endFrame":30,"text":"CAPTION"}]}
        blocks=[block(),{"id":"zoom","blockId":"punch-in","version":1,"parameters":{"scale":1.1}},
                {"id":"cap","blockId":"caption-pop","version":1,"parameters":{"color":"#FF0000","size":40,"x":.5,"y":.5}},
                {"id":"fade","blockId":"audio-fade","version":1,"parameters":{"seconds":.1}}]
        with tempfile.TemporaryDirectory() as directory:
            output=Path(directory)/"output.mp4"; editor_render.render(project([clip(blocks=blocks)]),{"source":asset},output)
            cap=cv2.VideoCapture(str(output)); ok,image=cap.read(); cap.release(); self.assertTrue(ok)
            b,g,r=cv2.split(image); self.assertGreater(int(((r>170)&(g<100)&(b<100)).sum()),40,"caption remains red")
            self.assertTrue(editor_render.probe(output,"output.mp4")["hasAudio"])
            # Compare decoded audio from the same edit with and without grayscale;
            # a silent AAC stream alone would not prove the audio survived.
            baseline=copy.deepcopy(blocks); baseline.pop(0)
            plain=Path(directory)/"plain.mp4"; editor_render.render(project([clip(blocks=baseline)]),{"source":asset},plain)
            def audio(path):
                raw=subprocess.check_output(["ffmpeg","-v","error","-i",str(path),"-map","0:a:0","-f","s16le","-acodec","pcm_s16le","-"])
                return np.frombuffer(raw,dtype="<i2").astype(np.int32)
            actual, reference=audio(output), audio(plain)
            self.assertGreater(np.max(np.abs(actual)),100)
            self.assertEqual(len(actual),len(reference))
            self.assertLessEqual(np.max(np.abs(actual-reference)),1)

    def test_colored_video_uses_luminance(self):
        source=ROOT/"worker/tests/fixtures/synthetic-variable-fps.webm"
        asset={"id":"source", **editor_render.probe(source,"synthetic.webm"), "path":str(source)}
        selected=clip(); selected["sourceInFrame"]=18
        with tempfile.TemporaryDirectory() as directory:
            output=Path(directory)/"output.mp4"; editor_render.render(project([selected]),{"source":asset},output)
            capture=cv2.VideoCapture(str(output)); ok,image=capture.read();capture.release();self.assertTrue(ok)
            actual=image[90,160].astype(int)
            self.assertTrue(np.all(np.abs(actual-18)<=10),f"Expected grayscale blue near 18: {actual}")

if __name__ == "__main__":
    unittest.main()
