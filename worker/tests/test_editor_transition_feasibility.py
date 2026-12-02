"""Hidden transition feasibility cases; this does not enable transition export."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from worker import editor_render
from worker.tests.test_editor_grayscale import clip, project, track

FIXTURE = Path(__file__).parent / "fixtures" / "transition-feasibility.json"
SOURCE_FIXTURE = Path(__file__).parent / "fixtures" / "synthetic-delayed-audio.mp4"


def scenario(case):
    assets = {
        "out": {"kind": "video", "durationFrames": 300, "hasAudio": False, "captions": []},
        "in": {
            "kind": case.get("incoming_kind", "video"),
            "durationFrames": case["incoming_asset_frames"],
            "hasAudio": False,
            "captions": [],
        },
    }
    outgoing = clip("out", blocks=[])
    outgoing.update(id="out-clip", durationFrames=case["outgoing_frames"])
    incoming = clip("in", blocks=[])
    incoming.update(
        id="in-clip",
        startFrame=case["outgoing_frames"],
        sourceInFrame=case["incoming_source_in"],
        durationFrames=case["incoming_frames"],
    )
    graph = project([outgoing, incoming])
    graph["tracks"][0]["transitions"] = [{
        "id": "transition",
        "kind": "cross-dissolve",
        "version": 1,
        "fromClipId": "out-clip",
        "toClipId": "in-clip",
        "durationFrames": case["transition_frames"],
    }]
    if case.get("lower_video_intersects_transition"):
        lower = clip("out", blocks=[])
        lower.update(id="lower-clip", startFrame=case["outgoing_frames"] - 1, durationFrames=2)
        graph["tracks"].insert(0, track("lower", "video", [lower]))
    return graph, assets


class TransitionFeasibility(unittest.TestCase):
    def test_candidate_shapes_and_safe_export_guard_preserves_fixture_bytes(self):
        fixture = json.loads(FIXTURE.read_text())
        # The FFmpeg Skill experiment is documented separately; this regression
        # checks the checked-in source fixture is present and remains untouched.
        source = SOURCE_FIXTURE.read_bytes()
        self.assertGreater(len(source), 0)
        accepted = []
        for case in fixture["cases"]:
            with self.subTest(case=case["id"]):
                graph, assets = scenario(case)
                if case["expected_validation"] == "rejected":
                    with self.assertRaises(ValueError):
                        editor_render.validate(graph, assets)
                    continue
                editor_render.validate(graph, assets)
                self.assertEqual(case.get("expected_export"), "explicitly-rejected")
                accepted.append((graph, assets))
        self.assertEqual(len(accepted), 3)
        for graph, assets in accepted:
            with tempfile.TemporaryDirectory() as directory:
                output = Path(directory) / "must-not-exist.mp4"
                with patch.object(editor_render, "run", side_effect=AssertionError("FFmpeg must not start")):
                    with self.assertRaisesRegex(ValueError, "not available for export yet"):
                        editor_render.render(graph, assets, output)
                self.assertFalse(output.exists())
        self.assertEqual(SOURCE_FIXTURE.read_bytes(), source)


if __name__ == "__main__":
    unittest.main()
