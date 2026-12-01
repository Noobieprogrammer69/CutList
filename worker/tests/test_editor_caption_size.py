"""Visual size checks for browser CSS vs real editor caption/title rendering.

The expected text width comes from the actual bundled Noto Sans Bold font,
not from ASS tags. Allow small rasterizer and H.264 differences. OpenCV/Pillow
are optional for this media check; the rest of Cutlist does not require them.
"""
import copy
import tempfile
import unittest
from struct import unpack_from
from pathlib import Path

import numpy as np

try:
    import cv2
    from PIL import ImageFont
except ImportError:
    cv2 = None
    ImageFont = None

from worker import editor_render

ROOT = Path(__file__).resolve().parents[2]


class FontMetricTest(unittest.TestCase):
    def test_scale_tracks_bundled_bold_font_metrics(self):
        data = (ROOT / "public/fonts/NotoSans-Bold.ttf").read_bytes()
        tables = {}
        for i in range(unpack_from(">H", data, 4)[0]):
            name, _, offset, _ = unpack_from(">4sIII", data, 12 + i * 16)
            tables[name] = offset
        units = unpack_from(">H", data, tables[b"head"] + 18)[0]
        ascent, descent = unpack_from(">HH", data, tables[b"OS/2"] + 74)
        self.assertAlmostEqual(editor_render.ASS_CSS_FONT_SCALE, (ascent + descent) / units)


@unittest.skipUnless(cv2 is not None and ImageFont is not None, "OpenCV and Pillow are required for this optional pixel check")
class CaptionSizeTest(unittest.TestCase):
    def test_rendered_caption_and_title_match_bundled_css_font_width(self):
        source = ROOT / "public/sample/studio-notes.mp4"
        font_path = ROOT / "public/fonts/NotoSans-Bold.ttf"
        asset = {"id": "source", **editor_render.probe(source, "Sample"), "path": str(source),
                 "captions": [{"startFrame": 0, "endFrame": 30, "text": "CAPTION CHECK"}]}
        video = {"id": "clip", "assetId": "source", "startFrame": 0, "sourceInFrame": 0,
                 "durationFrames": 30, "volume": 0, "transform": {"x": .5, "y": .5, "scale": 1},
                 "blocks": [{"id": "caption", "blockId": "caption-pop", "version": 1,
                             "parameters": {"size": 40, "x": .5, "y": .75}}]}
        title = {"id": "title", "text": "TITLE CHECK", "startFrame": 0, "sourceInFrame": 0,
                 "durationFrames": 30, "volume": 1, "textSize": 40,
                 "transform": {"x": .5, "y": .25, "scale": 1}, "blocks": []}
        def track(identifier, kind, clips):
            return {"id": identifier, "name": identifier, "kind": kind, "locked": False,
                    "hidden": False, "muted": False, "clips": clips}
        project = {"id": "font-size-test", "schemaVersion": 1, "name": "Font sizing", "revision": 0,
                   "fps": 30, "width": 1280, "height": 720, "background": "#000000", "assets": [],
                   "tracks": [track("video", "video", [video]), track("text", "text", [title])]}
        baseline = copy.deepcopy(project)
        baseline["tracks"][0]["clips"][0]["blocks"] = []
        baseline["tracks"][1]["clips"] = []
        with tempfile.TemporaryDirectory() as directory:
            paths = [Path(directory) / name for name in ("plain.mp4", "captioned.mp4")]
            for graph, path in zip((baseline, project), paths):
                editor_render.render(graph, {"source": asset}, path)
            frames = []
            for path in paths:
                capture = cv2.VideoCapture(str(path))
                try:
                    ok, frame = capture.read()
                    self.assertTrue(ok, f"Could not decode {path}")
                    frames.append(frame.astype(np.int16))
                finally:
                    capture.release()
            diff = np.max(np.abs(frames[1] - frames[0]), axis=2) > 45
            font = ImageFont.truetype(str(font_path), 40)
            for label, text, bounds in [("title", "TITLE CHECK", (120, 240)),
                                         ("caption", "CAPTION CHECK", (480, 600))]:
                with self.subTest(label=label):
                    y0, y1 = bounds
                    _, columns = np.where(diff[y0:y1, 100:1180])
                    self.assertGreater(len(columns), 100, "Expected visible rendered text")
                    actual = columns.max() - columns.min() + 1
                    expected = font.getlength(text)
                    self.assertLess(abs(actual - expected) / expected, .08,
                                    f"{label} width {actual}px differs from CSS font width {expected:.1f}px")

            # The browser wraps at 85% of the canvas using greedy word breaks.
            # Check real rendered line widths against independently measured
            # font widths for an unambiguous two-line caption.
            text = "Guest: Because the story was already there. I just had to cut out everything that was getting in its way."
            wrapped_asset = {**asset, "captions": [{"startFrame": 0, "endFrame": 30, "text": text}]}
            wrapped = copy.deepcopy(project)
            wrapped["tracks"][1]["clips"] = []
            path = Path(directory) / "wrapped.mp4"
            editor_render.render(wrapped, {"source": wrapped_asset}, path)
            capture = cv2.VideoCapture(str(path))
            try:
                ok, frame = capture.read()
                self.assertTrue(ok)
            finally:
                capture.release()
            changed = np.max(np.abs(frame.astype(np.int16) - frames[0]), axis=2) > 45
            bands, band = [], []
            for y in range(450, 630):
                columns = np.flatnonzero(changed[y, 50:1230])
                if len(columns) >= 5:
                    band.append(columns)
                elif band:
                    bands.append(np.concatenate(band)); band = []
            if band:
                bands.append(np.concatenate(band))
            self.assertEqual(len(bands), 2, "Expected two distinct caption lines")
            expected_lines = ["Guest: Because the story was already there. I just had",
                              "to cut out everything that was getting in its way."]
            for actual_pixels, expected_text in zip(bands, expected_lines):
                actual = actual_pixels.max() - actual_pixels.min() + 1
                expected = font.getlength(expected_text)
                self.assertLess(abs(actual - expected) / expected, .08,
                                f"Line width {actual}px differs from CSS width {expected:.1f}px")


if __name__ == "__main__":
    unittest.main()
