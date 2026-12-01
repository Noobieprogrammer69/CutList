"""Render hostile-looking plain text and compare it with the bundled font.

This exercises libass through Cutlist's actual exporter, not just its escaped
ASS string. Pixel checks need the optional OpenCV and Pillow packages.
"""
import tempfile
import unittest
from pathlib import Path

try:
    import cv2
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    cv2 = None
    ImageFont = None

from worker import editor_render

ROOT = Path(__file__).resolve().parents[2]


@unittest.skipUnless(cv2 is not None and ImageFont is not None, "OpenCV and Pillow required for rendered pixel check")
class AdversarialAssRenderTest(unittest.TestCase):
    def test_titles_render_nested_braces_and_backslashes_as_literal_text(self):
        cases = [
            r"LEFT \\{RIGHT} END",
            r"LEFT \\\{RIGHT} END",
            r"LEFT {{nested} braces} END",
            r"SAFE {\fs999} END",
            r"SAFE {\alpha&HFF&}{\p1} END",
            r"SAFE \\{\pos(1,1)} END",
        ]
        size = 42
        font = ImageFont.truetype(str(ROOT / "public/fonts/NotoSans-Bold.ttf"), size)
        with tempfile.TemporaryDirectory() as directory:
            for index, text in enumerate(cases):
                with self.subTest(text=text):
                    title = {"id": "title", "text": text, "startFrame": 0, "sourceInFrame": 0,
                             "durationFrames": 30, "volume": 1, "textSize": size,
                             "transform": {"x": .5, "y": .5, "scale": 1}, "blocks": []}
                    track = {"id": "text", "name": "Text", "kind": "text", "locked": False,
                             "hidden": False, "muted": False, "clips": [title]}
                    project = {"id": "adversarial-test", "schemaVersion": 1, "name": "Text", "revision": 0,
                               "fps": 30, "width": 1280, "height": 720, "background": "#000000",
                               "assets": [], "tracks": [track]}
                    path = Path(directory) / f"title-{index}.mp4"
                    editor_render.render(project, {}, path)
                    capture = cv2.VideoCapture(str(path))
                    try:
                        ok, frame = capture.read()
                        self.assertTrue(ok, "Rendered frame must decode")
                    finally:
                        capture.release()
                    ys, xs = np.where(np.all(frame > 180, axis=2))
                    self.assertGreater(len(xs), 100, "Literal text must stay visible")
                    actual_width = int(xs.max() - xs.min() + 1)
                    reference = Image.new("L", (1280, 150))
                    ImageDraw.Draw(reference).text((0, 0), text, font=font, fill=255)
                    ref_y, ref_x = np.where(np.asarray(reference) > 180)
                    self.assertGreater(len(ref_x), 100, "Bundled-font reference must be visible")
                    expected_width = int(ref_x.max() - ref_x.min() + 1)
                    self.assertLessEqual(abs(actual_width - expected_width), 4,
                                         (text, actual_width, expected_width))
                    self.assertLess(abs((xs.max() + xs.min()) / 2 - 640), 5,
                                    "Text must remain horizontally centered")
                    expected_height = int(ref_y.max() - ref_y.min() + 1)
                    self.assertLessEqual(abs(int(ys.max() - ys.min() + 1) - expected_height), 4,
                                         "Override-like text must stay on one normally sized line")


if __name__ == "__main__":
    unittest.main()
