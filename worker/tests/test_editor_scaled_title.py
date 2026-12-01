"""Scaled title export must not silently reflow text that preview wrapped first."""
import asyncio
import copy
import tempfile
import time
import unittest
from pathlib import Path

import httpx
from fastapi import FastAPI

from worker import editor_render
from worker.editor_api import install
from worker.store import Store

ROOT = Path(__file__).resolve().parents[2]


def title(text, scale=2, size=40):
    return {"id": "title", "text": text, "startFrame": 0, "sourceInFrame": 0,
            "durationFrames": 30, "volume": 1, "textSize": size,
            "transform": {"x": .5, "y": .25, "scale": scale}, "blocks": []}


def project(clip, width=1280, hidden=False):
    return {"id": "scaled-title-test", "schemaVersion": 1, "name": "Scaled title", "revision": 0,
            "fps": 30, "width": width, "height": 720, "background": "#000000", "assets": [],
            "tracks": [{"id": "text", "name": "Text", "kind": "text", "locked": False,
                        "hidden": hidden, "muted": False, "clips": [clip]}]}


class ScaledTitleGuardTest(unittest.TestCase):
    def test_short_ascii_and_unscaled_titles_remain_eligible(self):
        for clip in [title("Short title", 2), title("An editable title", 1.1),
                     title("Long title " * 20, 1), title("多言語", 1), title("SHORT\nTITLE", .5)]:
            with self.subTest(clip=clip):
                graph = project(clip)
                before = copy.deepcopy(graph)
                editor_render.validate(graph, {})
                editor_render.validate_scaled_title_exports(graph)
                self.assertEqual(graph, before)

    def test_risky_scaled_layout_is_rejected_at_render_not_save_validation(self):
        examples = [title("A LONG TITLE WITH MANY WORDS THAT WILL WRAP BEFORE THE ELEMENT IS SCALED", 2),
                    title("W" * 40, .5), title("SHORT\n" + "W" * 30, 2),
                    # The worst-case glyph bound can reject narrow text that would fit.
                    title("i" * 30, 1.1), title("多言語", 1.2)]
        for clip in examples:
            with self.subTest(text=clip["text"], scale=clip["transform"]["scale"]):
                graph = project(clip)
                editor_render.validate(graph, {})  # User can still save and reopen the graph.
                with tempfile.TemporaryDirectory() as tmp:
                    target = Path(tmp) / "output.mp4"
                    with self.assertRaisesRegex(ValueError, "may wrap differently"):
                        editor_render.render(graph, {}, target)
                    self.assertFalse(target.exists())
        editor_render.validate_scaled_title_exports(project(examples[0], hidden=True))
        for x in (.1, .5, .9):
            off_center = title("Short title", 2)
            off_center["transform"]["x"] = x
            editor_render.validate_scaled_title_exports(project(off_center))
            risky = copy.deepcopy(examples[0]); risky["transform"]["x"] = x
            with self.assertRaisesRegex(ValueError, "may wrap differently"):
                editor_render.validate_scaled_title_exports(project(risky))

    def test_short_scaled_title_really_renders(self):
        graph = project(title("Short title", 2))
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "short-title.mp4"
            editor_render.render(graph, {}, target)
            self.assertTrue(target.is_file())
            self.assertGreater(target.stat().st_size, 1000)

    def test_printable_ascii_bound_covers_bundled_bold_font_advances(self):
        try:
            from PIL import ImageFont
        except ImportError:
            self.skipTest("Pillow is optional; bundled-font advance check unavailable")
        font = ImageFont.truetype(str(ROOT / "public/fonts/NotoSans-Bold.ttf"), 1000)
        for code in range(32, 127):
            self.assertLessEqual(font.getlength(chr(code)), 1000, repr(chr(code)))


class ScaledTitleApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.app = FastAPI()
        @self.app.middleware("http")
        async def owner(request, call_next):
            request.state.owner = "alice"
            return await call_next(request)
        self.service = install(self.app, Store(self.temp.name), Path(self.temp.name), ROOT)
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test")
        async def heartbeat():
            while True:
                await asyncio.sleep(.025)
        self.heartbeat = asyncio.create_task(heartbeat())

    async def asyncTearDown(self):
        await self.client.aclose()
        self.service.shutdown()
        self.heartbeat.cancel()
        self.temp.cleanup()

    async def test_unsafe_title_saves_but_export_reports_useful_error(self):
        created = await self.client.post("/api/editor/projects", json={"name": "Title test"})
        self.assertEqual(created.status_code, 201, created.text)
        graph = created.json()
        graph["tracks"][2]["clips"] = [title("A LONG TITLE WITH MANY WORDS THAT WILL WRAP BEFORE THE ELEMENT IS SCALED", 2)]
        base = f"/api/editor/projects/{graph['id']}"
        saved = await self.client.put(base, json=graph)
        self.assertEqual(saved.status_code, 200, saved.text)
        graph = saved.json()
        result = await self.client.post(base + "/exports", json={"revision": graph["revision"]})
        self.assertEqual(result.status_code, 202, result.text)
        path = base + "/exports/" + result.json()["id"]
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            status = (await self.client.get(path)).json()
            if status["status"] in {"error", "completed"}:
                break
            await asyncio.sleep(.05)
        self.assertEqual(status["status"], "error", status)
        self.assertIn("may wrap differently", status["message"])
        self.assertIn("100%", status["message"])
        self.assertEqual((await self.client.get(base)).json(), graph)


if __name__ == "__main__":
    unittest.main()
