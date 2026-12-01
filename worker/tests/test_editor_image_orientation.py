"""Synthetic JPEG EXIF orientation and real editor export regression.

Uses the local FFmpeg/FFprobe executables; requires no camera files or Pillow.
"""
import hashlib
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from worker import editor_render


def jpeg_with_orientation(path, orientation):
    width, height = 120, 80
    colors = ((255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0))
    pixels = bytes(component for y in range(height) for x in range(width)
                   for component in colors[(2 if y >= 40 else 0) + (1 if x >= 60 else 0)])
    jpeg = subprocess.check_output(["ffmpeg", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                                    "-s", "120x80", "-i", "pipe:0", "-frames:v", "1", "-q:v", "1",
                                    "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"], input=pixels)
    # TIFF little-endian IFD0 with one SHORT Orientation entry (tag 274).
    tiff = b"II" + struct.pack("<HIH", 42, 8, 1) + struct.pack("<HHIHHI", 274, 3, 1, orientation, 0, 0)
    payload = b"Exif\x00\x00" + tiff
    path.write_bytes(jpeg[:2] + b"\xff\xe1" + struct.pack(">H", len(payload) + 2) + payload + jpeg[2:])


def graph(grayscale=False):
    blocks = [{"id": "gray", "blockId": "grayscale", "version": 1, "parameters": {}}] if grayscale else []
    clip = {"id": "clip", "assetId": "asset", "startFrame": 0, "sourceInFrame": 0, "durationFrames": 6,
            "volume": 0, "transform": {"x": .5, "y": .5, "scale": 1}, "blocks": blocks}
    track = {"id": "track", "name": "track", "kind": "video", "locked": False, "hidden": False,
             "muted": False, "clips": [clip]}
    return {"id": "test", "schemaVersion": 1, "name": "orientation", "revision": 0, "fps": 30,
            "width": 320, "height": 180, "background": "#00FFFF", "assets": [], "tracks": [track]}


class ImageOrientation(unittest.TestCase):
    def test_decoded_geometry_and_stale_saved_metadata_for_all_orientations(self):
        # Expected displayed corner order: red, green, blue, yellow = 0..3.
        orders = ((0, 1, 2, 3), (1, 0, 3, 2), (3, 2, 1, 0), (2, 3, 0, 1),
                  (0, 2, 1, 3), (2, 0, 3, 1), (3, 1, 2, 0), (1, 3, 0, 2))
        colors = ((255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0))
        with tempfile.TemporaryDirectory() as directory:
            for orientation, order in enumerate(orders, 1):
                with self.subTest(orientation=orientation):
                    source = Path(directory) / f"{orientation}.jpg"
                    jpeg_with_orientation(source, orientation)
                    original = hashlib.sha256(source.read_bytes()).digest()
                    info = editor_render.probe(source, source.name)
                    self.assertEqual((info["width"], info["height"]), (80, 120) if orientation >= 5 else (120, 80))
                    # Old projects stored encoded, not displayed, JPEG dimensions.
                    asset = {"id": "asset", **info, "width": 120, "height": 80, "path": str(source)}
                    output = Path(directory) / f"{orientation}.mp4"
                    editor_render.render(graph(), {"asset": asset}, output)
                    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(output), "-frames:v", "1",
                                                   "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"])
                    self.assertEqual(len(raw), 320 * 180 * 3)
                    def pixel(x, y):
                        i = (y * 320 + x) * 3
                        return raw[i:i + 3]
                    # Portrait is 120x180 centered, landscape is 270x180 centered.
                    x_positions = (130, 190) if orientation >= 5 else (93, 227)
                    for index, (x, y) in enumerate(( (x_positions[0], 45), (x_positions[1], 45),
                                                     (x_positions[0], 135), (x_positions[1], 135) )):
                        expected = colors[order[index]]
                        self.assertTrue(all(abs(a - b) <= 20 for a, b in zip(pixel(x, y), expected)),
                                        f"orientation {orientation}, corner {index}: {list(pixel(x, y))} vs {expected}")
                    if orientation >= 5:
                        self.assertTrue(all(abs(a-b) <= 15 for a,b in zip(pixel(50, 90), (0,255,255))),
                                        f"portrait matte: {list(pixel(50,90))}")
                    self.assertEqual(hashlib.sha256(source.read_bytes()).digest(), original)
                    self.assertEqual((asset["width"], asset["height"]), (120, 80))

    def test_grayscale_uses_reoriented_stale_image_geometry(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "rotated.jpg"; jpeg_with_orientation(source, 6)
            info = editor_render.probe(source, source.name)
            asset = {"id": "asset", **info, "width": 120, "height": 80, "path": str(source)}
            output = Path(directory) / "out.mp4"
            editor_render.render(graph(grayscale=True), {"asset": asset}, output)
            raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(output), "-frames:v", "1",
                                           "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"])
            def pixel(x, y):
                i = (y * 320 + x) * 3
                return raw[i:i + 3]
            matte = pixel(50, 90); blue_gray = pixel(130, 45); red_gray = pixel(190, 45)
            self.assertTrue(all(abs(a-b) <= 15 for a,b in zip(matte, (0,255,255))))
            self.assertTrue(all(abs(v-18) <= 15 for v in blue_gray), list(blue_gray))
            self.assertTrue(all(abs(v-54) <= 15 for v in red_gray), list(red_gray))

    def test_unreadable_dimensions_and_probe_timeout_are_actionable(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "test.jpg"; jpeg_with_orientation(source, 6)
            run = subprocess.run
            def without_dimensions(command, **options):
                result = run(command, **options)
                if "framehash" in command:
                    return subprocess.CompletedProcess(command, 0, b"no dimensions", b"")
                return result
            with patch.object(editor_render.subprocess, "run", side_effect=without_dimensions):
                with self.assertRaisesRegex(ValueError, "decoded image dimensions"):
                    editor_render.probe(source, source.name)
            def timeout(command, **options):
                if "framehash" in command:
                    raise subprocess.TimeoutExpired(command, 30)
                return run(command, **options)
            with patch.object(editor_render.subprocess, "run", side_effect=timeout):
                with self.assertRaisesRegex(ValueError, "timed out"):
                    editor_render.probe(source, source.name)

    def test_cancel_after_one_probe_stops_before_render(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "test.jpg"; jpeg_with_orientation(source, 6)
            info = editor_render.probe(source, source.name)
            asset = {"id": "asset", **info, "path": str(source)}
            calls = []
            def check():
                calls.append(True)
                if len(calls) == 3:
                    raise RuntimeError("Export cancelled")
            output = Path(directory) / "cancelled.mp4"
            with self.assertRaisesRegex(RuntimeError, "Export cancelled"):
                editor_render.render(graph(), {"asset": asset}, output, check=check)
            self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
