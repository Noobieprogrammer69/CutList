"""Original-array caption priority across the real JS selector and ASS/FFmpeg.

Logical interval assertions reconstruct integer frames from ASS centiseconds.
Caption times floor to the preceding centisecond, preserving each half-open
30 fps frame boundary; libass pop interpolation still has millisecond/font
tolerance. Real media comparisons allow small H.264 pixel noise.
These tests do not establish ordinary-browser rasterization/playback parity.
"""
import copy
import hashlib
import json
from pathlib import Path
import random
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import numpy as np

from worker import editor_render

ROOT = Path(__file__).resolve().parents[2]


def cue(start, end, text):
    return {"startFrame": start, "endFrame": end, "text": text}


def clip(identifier, source=0, start=0, duration=120, asset="a", captions=True):
    return {"id": identifier, "assetId": asset, "startFrame": start, "sourceInFrame": source,
            "durationFrames": duration, "volume": 0, "transform": {"x": .5, "y": .5, "scale": 1},
            "blocks": [{"id": identifier + "-captions", "blockId": "caption-pop", "version": 1,
                        "parameters": {"size": 26, "y": .78}}] if captions else []}


def track(identifier, clips, **extra):
    return {"id": identifier, "name": identifier, "kind": "video", "locked": False,
            "hidden": False, "muted": False, "clips": clips, **extra}


def project(tracks, assets=None):
    return {"id": "caption-test", "schemaVersion": 1, "name": "Caption parity", "revision": 0,
            "fps": 30, "width": 320, "height": 180, "background": "#000000",
            "tracks": tracks, "assets": assets or []}


def js_selection(payload):
    process = subprocess.run(["node", str(ROOT / "tests/editor-caption-fixture.mjs")],
                             input=json.dumps(payload), capture_output=True, text=True, cwd=ROOT, timeout=25)
    if process.returncode:
        raise AssertionError(process.stderr)
    return json.loads(process.stdout)


def stamp_frame(stamp):
    hours, minutes, seconds = stamp.split(":")
    return round((int(hours) * 3600 + int(minutes) * 60 + float(seconds)) * 30)


def events(ass):
    result = []
    for line in ass.splitlines():
        if not line.startswith("Dialogue: "):
            continue
        layer, start, end, _, body = line[len("Dialogue: "):].split(",", 4)
        tags, text = body[1:].split("}", 1)
        result.append({"layer": int(layer), "start": stamp_frame(start), "end": stamp_frame(end),
                       "tags": tags, "text": text})
    return result


def active_events(ass, frame):
    return [event for event in events(ass) if event["start"] <= frame < event["end"]]


class CaptionSelectionTest(unittest.TestCase):
    def test_confirmed_unsorted_overlap_exports_only_first_original_cue(self):
        captions = [cue(30, 90, "FIRST"), cue(0, 120, "SECOND")]
        item = clip("scene")
        ass = editor_render.subtitles(project([]), [(track("v", [item]), item)],
                                      {"a": {"captions": captions}}, 30, 60)
        self.assertEqual([event["text"] for event in events(ass)], ["FIRST"])

    def test_caption_stamps_switch_on_intended_frame_for_all_frame_residues(self):
        for frame in range(1, 200):
            stamp = editor_render.ass_frame_stamp(frame)
            hours, minutes, seconds = stamp.split(":")
            centiseconds = (int(hours) * 3600 + int(minutes) * 60) * 100 + round(float(seconds) * 100)
            # Integer comparisons to exact frame time: the event cannot touch
            # the preceding frame, nor start later than its intended frame.
            self.assertGreater(centiseconds * 30, (frame - 1) * 100)
            self.assertLessEqual(centiseconds * 30, frame * 100)
            self.assertEqual(stamp_frame(stamp), frame)
        self.assertEqual(editor_render.ass_stamp(2 / 30), "0:00:00.07", "Text/global stamp behavior is unchanged")

    def test_sweep_winners_match_real_javascript_and_naive_find_every_frame(self):
        examples = [[], [cue(30, 90, "FIRST"), cue(0, 120, "SECOND")],
                    [cue(8, 12, "nested"), cue(4, 16, "outer"), cue(0, 20, "long"),
                     cue(8, 24, "tied"), cue(20, 21, "boundary"), cue(27, 28, "isolated")],
                    [cue(0, 3, "tie-first"), cue(0, 3, "tie-second"), cue(3, 4, "next")]]
        rng = random.Random(481516)
        for run in range(18):
            captions = []
            for position in range(120):
                start = rng.randrange(160)
                captions.append(cue(start, start + rng.randrange(1, 70), f"{run}-{position}"))
            rng.shuffle(captions)
            examples.append(captions)
        cases = [{"captions": captions, "frames": list(range(231))} for captions in examples]
        js = js_selection({"cases": cases})["cases"]
        for captions, expected in zip(examples, js):
            before = copy.deepcopy(captions)
            lookup = editor_render.CaptionLookup(captions)
            for frame, index in enumerate(expected):
                spans = list(lookup.between(frame, frame + 1))
                self.assertLessEqual(len(spans), 1)
                actual = spans[0][2] if spans else None
                naive = next((c for c in captions if c["startFrame"] <= frame < c["endFrame"]), None)
                self.assertIs(actual, naive, (captions, frame))
                self.assertIs(actual, captions[index] if index >= 0 else None)
            self.assertEqual(captions, before)
            self.assertEqual(list(lookup.between(5, 5)), [])
            self.assertEqual(list(lookup.between(9, 2)), [])

    def test_actual_js_project_selection_matches_trim_reuse_layers_and_sections(self):
        captions = [cue(30, 90, "FIRST"), cue(0, 120, "SECOND"), cue(12, 35, "TIED-LOW"),
                    cue(125, 141, "LATE")]
        a = {"id": "a", "captions": captions}
        b = {"id": "b", "captions": [cue(0, 5, "UPPER-FIRST"), cue(0, 200, "UPPER") ]}
        graph = project([track("lower", [clip("trimmed", source=15, start=6, duration=99),
                                         clip("reused", source=27, start=117, duration=80)]),
                         track("upper", [clip("overlaid", source=2, start=0, duration=180, asset="b")]),
                         track("hidden", [clip("hidden-clip", duration=200)], hidden=True)], [a, b])
        before = copy.deepcopy(graph)
        frames = list(range(201))
        expected = js_selection({"project": graph, "projectFrames": frames})["project"]
        assets = {"a": a, "b": b}
        visible = [(t, c) for t in graph["tracks"] if not t["hidden"] for c in t["clips"]]
        edges = sorted({0, 201, 2, 8, 17, 43, 75, 92, 124, 169,
                        *(value for _, c in visible for value in (c["startFrame"], c["startFrame"] + c["durationFrames"]))})
        prepared = {}
        with patch.object(editor_render, "CaptionLookup", wraps=editor_render.CaptionLookup) as build:
            for start, end in zip(edges, edges[1:]):
                active = [(t, c) for t, c in visible if c["startFrame"] <= start < c["startFrame"] + c["durationFrames"]]
                ass = editor_render.subtitles(graph, active, assets, start, end, prepared)
                for frame in range(start, end):
                    self.assertEqual([v["text"] for v in active_events(ass, frame - start)],
                                     [v["text"] for v in expected[frame]], (start, end, frame))
            self.assertEqual(build.call_count, 2, "Each source must be resolved once across all sections/reuse")
        self.assertEqual(graph, before)
        for start, end in [(0, 20), (31, 35), (90, 100), (199, 205)]:
            item = graph["tracks"][0]["clips"][0]
            self.assertEqual(editor_render.subtitles(graph, [(graph["tracks"][0], item)], assets, start, end),
                             editor_render.subtitles(graph, [(graph["tracks"][0], item)], assets, start, end, prepared))

    def test_short_occlusion_and_segment_restart_keep_original_clipped_pop_phase(self):
        # Lower-priority LONG resumes after only two project frames: its pop must
        # already be 2/3.6 complete, even when the resume occurs inside a section.
        captions = [cue(11, 12, "OCCLUDER"), cue(0, 30, "LONG")]
        item = clip("trim", source=10, start=30, duration=20)
        active = [(track("video", [item]), item)]
        assets = {"a": {"captions": captions}}
        graph = project([])
        whole = events(editor_render.subtitles(graph, active, assets, 30, 50))
        resumed = next(v for v in whole if v["text"] == "LONG" and v["start"] == 2)
        self.assertIn(r"\fscx103.333\fscy103.333", resumed["tags"])
        self.assertIn(r"\t(0,53,\fscx106\fscy106)", resumed["tags"])
        section = events(editor_render.subtitles(graph, active, assets, 33, 50))[0]
        self.assertEqual(section["text"], "LONG")
        self.assertIn(r"\fscx105.000\fscy105.000", section["tags"])
        self.assertIn(r"\t(0,20,\fscx106\fscy106)", section["tags"])
        settled = events(editor_render.subtitles(graph, active, assets, 34, 50))[0]
        self.assertIn(r"\fscx106.000\fscy106.000", settled["tags"])
        self.assertNotIn(r"\t(", settled["tags"])
        # Moving/reusing the same source starts its clipped-cue animation again.
        reused = clip("reuse", source=10, start=90, duration=20)
        first = events(editor_render.subtitles(graph, [(track("v", [reused]), reused)], assets, 90, 110))[0]
        self.assertIn(r"\fscx100.000\fscy100.000", first["tags"])

    def test_escaping_and_caption_text_layer_order_are_preserved(self):
        raw = "safe {caption} \\pos(1,1)\nnext\rline"
        items = [clip("front", asset="b"), clip("back")]
        title = {"id": "title", "text": "TITLE", "transform": {"x": .5, "y": .2, "scale": 1}, "blocks": []}
        active = [(track("titles", [title], kind="text"), title),
                  (track("back", [items[1]]), items[1]), (track("front", [items[0]]), items[0])]
        assets = {"a": {"captions": [cue(0, 120, raw)]},
                  "b": {"captions": [cue(0, 120, "TOP"), cue(0, 120, "HIDDEN-LOWER-PRIORITY")]}}
        ass = editor_render.subtitles(project([]), active, assets, 0, 120)
        values = events(ass)
        self.assertEqual([v["layer"] for v in values], [0, 1, 2])
        self.assertEqual([v["text"] for v in values], ["safe \\{{}caption} \\\u2060pos(1,1)\\Nnextline", "TOP", "TITLE"])
        self.assertNotIn(r"\pos(1,1)", ass)
        self.assertNotIn("HIDDEN-LOWER-PRIORITY", ass)

    def test_50000_cue_synthetic_construction_and_bounded_range_queries(self):
        # Both chronological and fully overlapping adversarial inputs. Timing is
        # evidence only; avoid a machine-dependent latency assertion.
        count = 50_000
        for name, captions in [
            ("disjoint", [cue(i * 3, i * 3 + 3, str(i)) for i in reversed(range(count))]),
            ("dense", [cue(i, i + count + 1, str(i)) for i in reversed(range(count))]),
        ]:
            started = time.perf_counter()
            lookup = editor_render.CaptionLookup(captions)
            constructed = time.perf_counter() - started
            started = time.perf_counter()
            queries = [list(lookup.between(i * 137, i * 137 + 1)) for i in range(1000)]
            queried = time.perf_counter() - started
            self.assertLessEqual(len(lookup.spans), count * 2 - 1)
            for position in range(0, 1000, 47):
                frame = position * 137
                expected = next((v for v in captions if v["startFrame"] <= frame < v["endFrame"]), None)
                self.assertIs(queries[position][0][2] if queries[position] else None, expected)
            print(f"caption synthetic {name}: cues={count}, spans={len(lookup.spans)}, "
                  f"build={constructed * 1000:.3f}ms, 1000 range queries={queried * 1000:.3f}ms")


class CaptionMediaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.directory = Path(cls.temp.name)
        cls.source = cls.directory / "immutable.mp4"
        subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-nostdin", "-y", "-threads", "1",
                        "-f", "lavfi", "-i", "color=black:s=320x180:r=30:d=5", "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", str(cls.source)], capture_output=True, check=True)
        cls.asset = {"id": "a", **editor_render.probe(cls.source, "Black"), "path": str(cls.source)}

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def pixels(self, target, frame):
        output = subprocess.check_output(["ffmpeg", "-v", "error", "-threads", "1", "-i", str(target),
                                          "-vf", f"select=eq(n\\,{frame})", "-frames:v", "1",
                                          "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
        self.assertEqual(len(output), 320 * 180 * 3)
        return np.frombuffer(output, dtype=np.uint8).reshape(180, 320, 3)

    def assert_caption_pixels(self, actual, expected):
        # Same libass/font render path; H.264's reference frames may differ after
        # a different preceding cue. Mean absolute error allows that encoding
        # noise, while white-mask overlap catches extra/missing caption glyphs.
        a, b = actual[110:170, 20:300], expected[110:170, 20:300]
        self.assertLess(float(np.mean(np.abs(a.astype(float) - b.astype(float)))), 1.0)
        mask_a, mask_b = np.all(a > 180, axis=2), np.all(b > 180, axis=2)
        self.assertGreater(np.count_nonzero(mask_b), 35, "Reference caption must be visible")
        self.assertGreater(np.count_nonzero(mask_a & mask_b) / np.count_nonzero(mask_a | mask_b), .94)

    def test_real_export_overlaps_trim_reuse_hidden_and_segment_boundaries(self):
        captions = [cue(30, 90, "FIRST"), cue(0, 120, "SECOND")]
        source_hash = hashlib.sha256(self.source.read_bytes()).hexdigest()
        item = clip("trimmed", source=15, duration=105)
        reused = clip("reused", source=30, start=120, duration=60)
        hidden = {**self.asset, "id": "hidden-asset", "captions": [cue(0, 150, "NEVER VISIBLE")]}
        titles = [{"id": f"title-{start}", "text": "section", "startFrame": start, "durationFrames": end - start,
                   "sourceInFrame": 0, "volume": 1, "blocks": [], "textSize": 12,
                   "transform": {"x": .2, "y": .15, "scale": 1}} for start, end in [(2, 6), (16, 22), (76, 80)]]
        graph = project([track("video", [item, reused]), track("titles", titles, kind="text"),
                         track("hidden", [clip("hidden-clip", duration=150, asset="hidden-asset")], hidden=True)])
        outputs = {}
        for name, selected in [("actual", captions), ("first", captions[:1]), ("second", captions[1:])]:
            asset = {**self.asset, "captions": selected}
            assets = {"a": asset, "hidden-asset": hidden}
            target = self.directory / f"{name}.mp4"
            before = copy.deepcopy((graph, assets))
            with patch.object(editor_render, "CaptionLookup", wraps=editor_render.CaptionLookup) as build:
                editor_render.render(graph, assets, target)
                self.assertEqual(build.call_count, 1, "Render must reuse one lookup and ignore hidden sources")
                self.assertIs(build.call_args.args[0], selected)
            self.assertEqual((graph, assets), before)
            outputs[name] = target
        # Each expected file has only one original cue, with its original onset.
        # Unlike a fabricated disjoint cue list, it cannot restart a resumed pop.
        for frame, reference in [(0, "second"), (3, "second"), (12, "second"),
                                 (15, "first"), (18, "first"), (45, "first"),
                                 (75, "second"), (76, "second"), (78, "second"), (99, "second"),
                                 (120, "first"), (123, "first"), (165, "first")]:
            with self.subTest(frame=frame, reference=reference):
                self.assert_caption_pixels(self.pixels(outputs["actual"], frame), self.pixels(outputs[reference], frame))
        self.assertLess(int(np.max(self.pixels(outputs["actual"], 111))), 10, "Gap/hidden captions must stay empty")
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).hexdigest(), source_hash)

    def test_real_short_occlusion_resumes_mid_pop_without_restarting(self):
        captions = [cue(0, 3, "OCCLUDER"), cue(0, 30, "CONTINUE")]
        graph = project([track("video", [clip("short", duration=30)])])
        outputs = []
        for name, selected in [("occluded", captions), ("uninterrupted", captions[1:])]:
            target = self.directory / f"{name}.mp4"
            editor_render.render(graph, {"a": {**self.asset, "captions": selected}}, target)
            outputs.append(target)
        for frame in [3, 6, 15, 27]:
            with self.subTest(frame=frame):
                self.assert_caption_pixels(self.pixels(outputs[0], frame), self.pixels(outputs[1], frame))

    def test_real_caption_boundaries_for_non_centisecond_frame_residues(self):
        graph = project([track("video", [clip("residues", duration=30)])])
        # Global frame starts 10/11 have the two nonzero centisecond residues.
        # The lower cue is already settled when occluded, so the references also
        # distinguish event selection from the allowed pop interpolation noise.
        for start in [10, 11]:
            captions = [cue(start, start + 1, "FIRST"), cue(0, 30, "SECOND")]
            outputs = {}
            for name, selected in [("actual", captions), ("first", captions[:1]), ("second", captions[1:])]:
                target = self.directory / f"residue-{start}-{name}.mp4"
                editor_render.render(graph, {"a": {**self.asset, "captions": selected}}, target)
                outputs[name] = target
            for frame, reference in [(start - 1, "second"), (start, "first"),
                                     (start + 1, "second"), (start + 2, "second")]:
                with self.subTest(start=start, frame=frame):
                    self.assert_caption_pixels(self.pixels(outputs["actual"], frame), self.pixels(outputs[reference], frame))


if __name__ == "__main__":
    unittest.main()
