"""Source-time regression using locally generated, timestamp-quantized video.

This covers one synthetic H.264/Matroska source, not all VFR or codecs. A
separate Chromium check observed the preceding picture at 2/30 seconds when
the following picture has a .067-second presentation timestamp.
"""
import bisect
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np

from worker import editor_render
from worker.tests.test_editor_frame_seek import asset, clip, graph, track


class MillisecondPtsTest(unittest.TestCase):
    def test_reused_source_and_sections_follow_source_presentation_times(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, output = root / 'synthetic.mkv', root / 'render.mp4'
            # High-contrast synthetic frames encode distinct neighboring
            # pictures; no user footage or generated artifacts are retained.
            colors = ((230, 20, 30), (20, 230, 40), (20, 30, 230))
            raw = b''.join(bytes(colors[i % 3]) * 160 * 90 for i in range(90))
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                            '-s', '160x90', '-r', '30', '-i', 'pipe:0', '-c:v', 'libx264',
                            '-crf', '0', '-pix_fmt', 'yuv420p', str(source)], input=raw, check=True)
            source_before = source.read_bytes()
            def frames(path):
                data = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-map', '0:v:0',
                                                '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
                return np.frombuffer(data, dtype=np.uint8).reshape((-1, 90, 160, 3))
            def timestamps(path):
                result = subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_frames',
                                                  '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', str(path)])
                return [float(item['best_effort_timestamp_time']) for item in json.loads(result)['frames']]
            pictures, pts = frames(source), timestamps(source)
            self.assertEqual((len(pictures), len(pts)), (90, 90))
            self.assertAlmostEqual(pts[2], .067, places=6)
            shots = [clip('a', 'source', 0, 0, 30), clip('b', 'source', 20, 30, 30), clip('c', 'source', 45, 60, 30)]
            def title(frame):
                return {'id': f'title-{frame}', 'text': 'x', 'textColor': '#000000', 'textSize': 12,
                        'startFrame': frame, 'sourceInFrame': 0, 'durationFrames': 1, 'volume': 0,
                        'transform': {'x': .95, 'y': .05, 'scale': 1}, 'blocks': []}
            boundaries = [title(f) for f in (14, 25, 44, 59, 60, 74)]
            editor_render.render(graph([track('video', 'video', shots), track('titles', 'text', boundaries)]),
                                 {'source': asset(source, 'source')}, output)
            result, out_pts = frames(output), timestamps(output)
            self.assertEqual((len(result), len(out_pts)), (90, 90))
            self.assertEqual(source.read_bytes(), source_before)
            for i, timestamp in enumerate(out_pts):
                self.assertLess(abs(timestamp - i / 30), .00002)
            def expected(source_frame):
                source_index = max(0, bisect.bisect_right(pts, source_frame / 30 + 1e-9) - 1)
                return pictures[source_index][45, 80].astype(int)
            for i, frame in enumerate(result):
                source_frame = i if i < 30 else (20 + i - 30 if i < 60 else 45 + i - 60)
                actual = frame[45, 80].astype(int)
                self.assertTrue(np.all(np.abs(actual - expected(source_frame)) <= 14),
                                f'project frame {i}, source time {source_frame}/30: {actual} != {expected(source_frame)}')
            # Show that an off-by-one source time is detectable at three clips.
            for i, source_frame in ((0, 0), (34, 24), (60, 45)):
                self.assertGreater(np.max(np.abs(result[i][45, 80].astype(int) - expected(source_frame + 1))), 14)


if __name__ == '__main__':
    unittest.main()
