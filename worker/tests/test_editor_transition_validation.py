"""Declarative transition validation; export is intentionally not enabled yet."""
import copy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi import HTTPException

from worker import editor_render
from worker.editor_api import EditorService
from worker.store import Store
from worker.tests.test_editor_grayscale import project, clip, track


def pair(incoming_kind="video"):
    assets={"source":{"kind":"video","durationFrames":300,"hasAudio":False,"captions":[]},
            "second":{"kind":incoming_kind,"durationFrames":300,"hasAudio":False,"captions":[]}}
    first=clip(blocks=[]); first["id"]="first"; first["durationFrames"]=30
    second=clip("second",blocks=[]);second.update(id="second-clip",startFrame=30,sourceInFrame=12,durationFrames=30)
    graph=project([first,second]); graph["tracks"][0]["transitions"]=[{
        "id":"transition", "kind":"cross-dissolve", "version":1,
        "fromClipId":"first", "toClipId":"second-clip", "durationFrames":9}]
    return graph,assets

class TransitionValidation(unittest.TestCase):
    def test_video_handles_and_image_holds(self):
        graph,assets=pair();self.assertIs(editor_render.validate(graph,assets),graph)
        graph["tracks"][0]["transitions"][0].update(version=1.0,durationFrames=9.0)
        editor_render.validate(graph,assets)  # JS parses integral JSON floats as numbers.
        graph,assets=pair("image");graph["tracks"][0]["clips"][1]["sourceInFrame"]=0
        editor_render.validate(graph,assets)
        # Existing projects without a transitions field continue to validate.
        del graph["tracks"][0]["transitions"];editor_render.validate(graph,assets)

    def test_untrusted_records_and_identifiers_are_rejected(self):
        graph,assets=pair(); valid=graph["tracks"][0]["transitions"][0]
        for change in [dict(version=True),dict(version=2),dict(kind="run-code"),dict(extra="x"),
                       dict(durationFrames=0),dict(durationFrames=301),dict(durationFrames=True),dict(durationFrames=1.5),
                       dict(fromClipId=[]),dict(fromClipId="missing"),dict(toClipId="first"),dict(id="first"),dict(id="🚀"),dict(id="a/b")]:
            bad=copy.deepcopy(graph);bad["tracks"][0]["transitions"][0]={**valid,**change}
            with self.subTest(change=change),self.assertRaises(ValueError):editor_render.validate(bad,assets)
        for collision in ("source","later-clip"):
            bad=copy.deepcopy(graph);bad["tracks"][0]["transitions"][0]["id"]=collision
            later=clip(blocks=[]);later.update(id="later-clip",startFrame=90)
            bad["tracks"].append(track("later","video",[later]))
            with self.subTest(collision=collision),self.assertRaisesRegex(ValueError,"unique"):editor_render.validate(bad,assets)
        bad=copy.deepcopy(graph);bad["tracks"][0]["transitions"].append({**valid,"id":"other"})
        with self.assertRaisesRegex(ValueError,"one visual dissolve"):editor_render.validate(bad,assets)
        bad=copy.deepcopy(graph);bad["tracks"][0]["transitions"]=None
        with self.assertRaises(ValueError):editor_render.validate(bad,assets)

    def test_adjacent_frames_and_incoming_restrictions(self):
        graph,assets=pair()
        for change in (lambda x:x["tracks"][0]["clips"][1].update(startFrame=31),
                       lambda x:x["tracks"][0]["clips"][1].update(sourceInFrame=8),
                       lambda x:x["tracks"][0]["transitions"][0].update(durationFrames=31),
                       lambda x:x["tracks"][0]["clips"][1]["blocks"].append({"id":"fade","blockId":"visual-fade","version":1,"parameters":{}})):
            bad=copy.deepcopy(graph);change(bad)
            with self.assertRaises(ValueError):editor_render.validate(bad,assets)
        graph["tracks"][0]["transitions"][0]["durationFrames"]=1
        editor_render.validate(graph,assets)

    def test_visible_lower_footage_at_transition_is_rejected(self):
        graph,assets=pair();lower=clip(blocks=[]);lower.update(id="lower-clip",startFrame=20,durationFrames=2)
        graph["tracks"].insert(0,track("lower","video",[lower]))
        with self.assertRaisesRegex(ValueError,"below"):editor_render.validate(graph,assets)
        graph["tracks"][0]["hidden"]=True;editor_render.validate(graph,assets)
        graph["tracks"][0]["hidden"]=False;graph["tracks"][1]["hidden"]=True;editor_render.validate(graph,assets)
        graph["tracks"][1]["hidden"]=False
        # Boundary is half-open: footage ending exactly at S-T is harmless.
        lower["durationFrames"]=1;editor_render.validate(graph,assets)
        lower.update(startFrame=30,durationFrames=1);editor_render.validate(graph,assets)

    def test_count_limits_are_checked_before_untrusted_entries(self):
        graph,assets=pair()
        graph["tracks"][0]["transitions"]=[None]*1001
        with self.assertRaisesRegex(ValueError,"1,000 transitions per track"):editor_render.validate(graph,assets)
        graph["tracks"]=[{**track(f"track-{n}","video",[]),"transitions":[None]*1000} for n in range(11)]
        with self.assertRaisesRegex(ValueError,"10,000 transitions per project"):editor_render.validate(graph,assets)

    def test_public_save_rejects_without_changing_revision_or_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            store=Store(directory);service=EditorService(store,Path(directory),Path(__file__).resolve().parents[2],1024**3)
            try:
                graph,_=pair();graph["id"]="a"*32;graph["tracks"]=[];graph["assets"]=[];graph["createdAt"]=0
                saved=service.put(graph,"owner")
                saved=service.add_asset(graph["id"],"owner",{"name":"sample.mp4","kind":"video","durationFrames":300,
                                      "hasAudio":False,"captions":[],"path":"synthetic-only"})
                before=service.owned(graph["id"],"owner");assets_before=service.assets(graph["id"])
                asset_id=next(iter(assets_before));changed=copy.deepcopy(before)
                a=clip(asset_id,blocks=[]);a.update(id="first",durationFrames=30)
                b=clip(asset_id,blocks=[]);b.update(id="second-clip",startFrame=30,sourceInFrame=12,durationFrames=30)
                changed["tracks"]=[{**track("video","video",[a,b]),"transitions":[{
                    "id":"transition","kind":"cross-dissolve","version":1,"fromClipId":"first","toClipId":"second-clip","durationFrames":9}]}]
                with self.assertRaises(HTTPException) as error:service.save(graph["id"],"owner",changed)
                self.assertEqual(error.exception.status_code,422);self.assertIn("not available",error.exception.detail)
                self.assertEqual(service.owned(graph["id"],"owner"),before);self.assertEqual(service.assets(graph["id"]),assets_before)
                # Missing and empty optional lists still work in the normal API.
                changed["tracks"][0]["transitions"]=[];empty=service.save(graph["id"],"owner",changed)
                self.assertEqual(empty["revision"],before["revision"]+1)
                del empty["tracks"][0]["transitions"];without=service.save(graph["id"],"owner",empty)
                self.assertEqual(without["revision"],empty["revision"]+1);self.assertEqual(service.assets(graph["id"]),assets_before)
            finally:service.shutdown()

    def test_export_explicitly_rejects_transitions_even_when_hidden(self):
        graph,assets=pair();graph["tracks"][0]["hidden"]=True
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(editor_render,"run",side_effect=AssertionError("must not start FFmpeg")):
                with self.assertRaisesRegex(ValueError,"not available for export yet"):
                    editor_render.render(graph,assets,Path(directory)/"out.mp4")

if __name__=="__main__":unittest.main()
