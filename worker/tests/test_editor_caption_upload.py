"""Caption replacements must leave saved editor graphs valid and recoverable."""
import asyncio
import copy
import tempfile
import unittest
from pathlib import Path

import httpx
from fastapi import FastAPI

from worker.editor_api import install
from worker.store import Store


ROOT = Path(__file__).resolve().parents[2]


class CaptionUploadTest(unittest.IsolatedAsyncioTestCase):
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
        created = await self.client.post("/api/editor/projects", json={"name": "Caption test"})
        self.base = f"/api/editor/projects/{created.json()['id']}"
        imported = await self.client.post(self.base + "/sample")
        self.assertEqual(imported.status_code, 200, imported.text)
        self.project = imported.json()
        self.asset = self.project["assets"][0]

    async def asyncTearDown(self):
        await self.client.aclose()
        self.service.shutdown()
        self.heartbeat.cancel()
        self.temp.cleanup()

    async def test_out_of_range_replacement_preserves_caption_block_and_revision(self):
        project = copy.deepcopy(self.project)
        project["tracks"][0]["clips"] = [{
            "id": "clip", "assetId": self.asset["id"], "startFrame": 0,
            "sourceInFrame": 0, "durationFrames": 30, "volume": 1,
            "transform": {"x": .5, "y": .5, "scale": 1},
            "blocks": [{"id": "caption", "blockId": "caption-pop", "version": 1, "parameters": {}}],
        }]
        saved = await self.client.put(self.base, json=project)
        self.assertEqual(saved.status_code, 200, saved.text)
        before = saved.json()
        path = self.base + f"/assets/{self.asset['id']}/captions"
        response = await self.client.post(path, content=b"1\n15:00:00,000 --> 15:00:01,000\nOut of range\n")
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIn("source", response.text.lower())
        after = (await self.client.get(self.base)).json()
        self.assertEqual(after, before)

        mixed = b"1\n00:00:00,000 --> 00:00:01,000\nValid line\n\n2\n15:00:00,000 --> 15:00:01,000\nOutside\n"
        response = await self.client.post(path, content=mixed)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([cue["text"] for cue in response.json()["assets"][0]["captions"]], ["Valid line"])

    async def test_subframe_only_cues_do_not_clear_existing_captions(self):
        path = self.base + f"/assets/{self.asset['id']}/captions"
        response = await self.client.post(path, content=b"1\n00:00:00,001 --> 00:00:00,010\nToo short\n")
        self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual((await self.client.get(self.base)).json(), self.project)


if __name__ == "__main__":
    unittest.main()
