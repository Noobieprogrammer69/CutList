"""User text must remain literal and must never become ASS override commands."""
import tempfile
import unittest
from pathlib import Path

try:
    import cv2
    import numpy as np
    from PIL import ImageFont
except ImportError:
    cv2 = None
    ImageFont = None

from worker import editor_render

ROOT = Path(__file__).resolve().parents[2]


class AssEscapingTest(unittest.TestCase):
    def test_plain_text_encoding_preserves_characters_without_ass_commands(self):
        cases = {
            r"A{B} C\N D": "A\\{{}B} C\\\u2060N D",
            r"{\pos(1,1)}": "\\{{}\\\u2060pos(1,1)}",
            r"{\alpha&HFF&}{\p1}": "\\{{}\\\u2060alpha&HFF&}\\{{}\\\u2060p1}",
            "one\\\\{two}\\": "one\\\u2060\\\u2060\\{{}two}\\\u2060",
            "line\\N\nnext\rline": "line\\\u2060N\\Nnextline",
            "\\\u2060already": "\\\u2060already",
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(editor_render.ass_escape(raw), expected)

    def test_subtitles_escape_untrusted_title_and_caption_independently(self):
        text = r"{\fs999}literal\N" + "\nnext"
        title = {"text": text, "transform": {"x": .5, "y": .25, "scale": 1}, "blocks": []}
        clip = {"assetId": "source", "sourceInFrame": 0, "startFrame": 0, "durationFrames": 30,
                "blocks": [{"blockId": "caption-pop", "parameters": {}}]}
        graph = {"width": 1280, "height": 720}
        assets = {"source": {"captions": [{"startFrame": 0, "endFrame": 30, "text": text}]}}
        ass = editor_render.subtitles(graph, [({"kind": "text"}, title), ({"kind": "video"}, clip)], assets, 0, 30)
        escaped = "\\{{}\\\u2060fs999}literal\\\u2060N\\Nnext"
        self.assertEqual(ass.count(escaped), 2)
        self.assertNotIn(r"{\fs999}", ass)
        self.assertNotIn("\nnext", ass)


@unittest.skipUnless(cv2 is not None and ImageFont is not None, "OpenCV and Pillow required for rendered pixel check")
class AssEscapeRenderTest(unittest.TestCase):
    def test_real_export_draws_literal_braces_backslash_and_override(self):
        font = ImageFont.truetype(str(ROOT / "public/fonts/NotoSans-Bold.ttf"), 50)
        cases = [r"A{B} C\N D", r"PREFIX {\pos(1,1)} SUFFIX", r"{\fs999} literal\N"]
        with tempfile.TemporaryDirectory() as directory:
            for index, value in enumerate(cases):
                with self.subTest(text=value):
                    clip = {"id": "title", "text": value, "startFrame": 0, "sourceInFrame": 0,
                            "durationFrames": 30, "volume": 1, "textSize": 50,
                            "transform": {"x": .5, "y": .5, "scale": 1}, "blocks": []}
                    track = {"id": "text", "name": "Text", "kind": "text", "locked": False,
                             "hidden": False, "muted": False, "clips": [clip]}
                    project = {"id": "literal-test", "schemaVersion": 1, "name": "Text", "revision": 0,
                               "fps": 30, "width": 1280, "height": 720, "background": "#000000",
                               "assets": [], "tracks": [track]}
                    path = Path(directory) / f"title-{index}.mp4"
                    editor_render.render(project, {}, path)
                    capture = cv2.VideoCapture(str(path))
                    try:
                        ok, frame = capture.read()
                        self.assertTrue(ok)
                    finally:
                        capture.release()
                    ys, xs = np.where(np.all(frame > 180, axis=2))
                    self.assertGreater(len(xs), 100, "Text must remain visible")
                    width = int(xs.max() - xs.min() + 1)
                    expected = font.getlength(value)
                    self.assertLess(abs(width - expected) / expected, .08, (width, expected))
                    self.assertLess(abs((xs.max() + xs.min()) / 2 - 640), 5, "Text must remain centered")
                    self.assertLess(int(ys.max() - ys.min()), 55, "Literal \\N must not create a line break")

    def test_real_caption_export_renders_override_as_literal_text(self):
        text = r"CAP {\fs999} \N"
        graph = {"id": "caption-test", "schemaVersion": 1, "name": "Caption", "revision": 0,
                 "fps": 30, "width": 1280, "height": 720, "background": "#000000",
                 "assets": [], "tracks": []}
        clip = {"id": "clip", "assetId": "source", "startFrame": 0, "sourceInFrame": 0,
                "durationFrames": 30, "volume": 0, "transform": {"x": .5, "y": .5, "scale": 1},
                "blocks": [{"id": "caption", "blockId": "caption-pop", "version": 1,
                            "parameters": {"size": 50, "x": .5, "y": .5}}]}
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "black.mp4"
            # A black title sets a short duration without visible pixels.
            blank = {"id": "blank", "text": "blank", "startFrame": 0, "sourceInFrame": 0,
                     "durationFrames": 30, "volume": 0, "textColor": "#000000", "transform": {"x": .5, "y": .5, "scale": 1}, "blocks": []}
            graph["tracks"] = [{"id": "text", "name": "Text", "kind": "text", "hidden": False,
                                "locked": False, "muted": False, "clips": [blank]}]
            editor_render.render(graph, {}, source)
            asset = {"id": "source", **editor_render.probe(source, "Black"), "path": str(source),
                     "captions": [{"startFrame": 0, "endFrame": 30, "text": text}]}
            graph["tracks"] = [{"id": "video", "name": "Video", "kind": "video", "hidden": False,
                                "locked": False, "muted": False, "clips": [clip]}]
            path = Path(directory) / "caption.mp4"
            editor_render.render(graph, {"source": asset}, path)
            capture = cv2.VideoCapture(str(path))
            try:
                ok, frame = capture.read()
                self.assertTrue(ok)
            finally:
                capture.release()
            ys, xs = np.where(np.all(frame > 180, axis=2))
            self.assertGreater(len(xs), 100)
            expected = ImageFont.truetype(str(ROOT / "public/fonts/NotoSans-Bold.ttf"), 50).getlength(text)
            width = int(xs.max() - xs.min() + 1)
            self.assertLess(abs(width - expected) / expected, .08, (width, expected))
            self.assertLess(abs((xs.max() + xs.min()) / 2 - 640), 5)
            self.assertLess(int(ys.max() - ys.min()), 55)

    def test_real_export_preserves_actual_newlines_and_literal_backslashes(self):
        clip = {"id": "title", "text": "First {line}\nSecond \\N", "startFrame": 0, "sourceInFrame": 0,
                "durationFrames": 30, "volume": 1, "textSize": 50,
                "transform": {"x": .5, "y": .5, "scale": 1}, "blocks": []}
        track = {"id": "text", "name": "Text", "kind": "text", "locked": False,
                 "hidden": False, "muted": False, "clips": [clip]}
        project = {"id": "newline-test", "schemaVersion": 1, "name": "Text", "revision": 0,
                   "fps": 30, "width": 1280, "height": 720, "background": "#000000",
                   "assets": [], "tracks": [track]}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "newlines.mp4"
            editor_render.render(project, {}, path)
            capture = cv2.VideoCapture(str(path))
            try:
                ok, frame = capture.read()
                self.assertTrue(ok)
            finally:
                capture.release()
        rows = np.any(np.all(frame > 180, axis=2), axis=1)
        bands = []
        for y, active in enumerate(rows):
            if active and (not bands or y > bands[-1][-1] + 1):
                bands.append([y])
            elif active:
                bands[-1].append(y)
        self.assertEqual(len(bands), 2, "One actual newline and no literal backslash-N line break")
        font = ImageFont.truetype(str(ROOT / "public/fonts/NotoSans-Bold.ttf"), 50)
        for band, expected_text in zip(bands, ["First {line}", "Second \\N"]):
            ys, xs = np.where(np.all(frame[band[0]:band[-1] + 1] > 180, axis=2))
            width = int(xs.max() - xs.min() + 1)
            expected = font.getlength(expected_text)
            self.assertLess(abs(width - expected) / expected, .08, (width, expected))


if __name__ == "__main__":
    unittest.main()
