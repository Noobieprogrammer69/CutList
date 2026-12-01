"""Frame-sampled visual fade: synthetic RGBA, FFmpeg, and caption/audio checks.

The optional pixel checks use OpenCV. PNGs are generated in temporary storage;
no user media or network access is used.
"""
import copy
import subprocess
import tempfile
import unittest
from pathlib import Path

try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None

from worker import editor_render
from worker.tests.test_editor_grayscale import png, project, clip, track, block

ROOT = Path(__file__).resolve().parents[2]

def fade(frames=9, **overrides):
    return {"id":"fade", "blockId":"visual-fade", "version":1, "parameters":{"frames":frames}, **overrides}

class VisualFadeValidation(unittest.TestCase):
    def test_rejects_invalid_types_parameters_targets_and_versions(self):
        asset={"kind":"image", "durationFrames":30,"hasAudio":False,"captions":[]}
        for value in [0,301,1.5,True,"9",None]:
            with self.subTest(frames=value), self.assertRaises(ValueError):
                editor_render.validate(project([clip(blocks=[fade(value)])]),{"source":asset})
        for bad in [fade(parameters={"frames":9,"expr":"system()"}),fade(version=True),fade(version=2),fade(extra="bad")]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                editor_render.validate(project([clip(blocks=[bad])]),{"source":asset})
        editor_render.validate(project([clip(blocks=[fade(parameters={})])]),{"source":asset})
        audio={"source":{"kind":"audio","durationFrames":30,"hasAudio":True,"captions":[]}}
        with self.assertRaisesRegex(ValueError,"Visual fade"):
            editor_render.validate(project([clip(blocks=[fade()])],"audio"),audio)
        text={"id":"title","text":"text","startFrame":0,"sourceInFrame":0,"durationFrames":30,"volume":0,
              "transform":{"x":.5,"y":.5,"scale":1},"blocks":[fade()]}
        with self.assertRaisesRegex(ValueError,"Visual fade"):
            editor_render.validate(project([text],"text"),{})

@unittest.skipUnless(cv2 is not None,"OpenCV is required for optional visual pixel checks")
class VisualFadePixels(unittest.TestCase):
    def frames(self, path):
        capture=cv2.VideoCapture(str(path)); self.assertAlmostEqual(capture.get(cv2.CAP_PROP_FPS),30,places=3)
        frames=[]
        while True:
            ok,image=capture.read()
            if not ok: break
            frames.append(image)
        capture.release(); return frames

    def test_midpoint_alpha_short_clips_and_sections(self):
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/"rgba.png"; png(source)
            asset={"id":"source", **editor_render.probe(source,"synthetic.png"),"path":str(source)}
            for duration in (1,2,5,30):
                selected=clip(blocks=[fade(6)]); selected["durationFrames"]=duration
                whole=project([selected]); output=Path(directory)/f"whole-{duration}.mp4"
                editor_render.render(whole,{"source":asset},output); frames=self.frames(output)
                self.assertEqual(len(frames),duration)
                # PNG has opaque red in the top left and half-alpha red in the
                # bottom right, against a cyan canvas. D=1 is fully visible;
                # D=2 yields half opacity for both samples.
                ramp=min(6,duration/2)
                for index, image in enumerate(frames):
                    a=min(1,(index+.5)/ramp,(duration-index-.5)/ramp)
                    for x,y,source_alpha in [(40,40,1),(240,140,128/255)]:
                        opacity=a*source_alpha
                        expected=np.array([255*opacity,255*(1-opacity),255*(1-opacity)])
                        actual=image[y,x][::-1].astype(float)
                        self.assertTrue(np.all(np.abs(actual-expected)<=12),f"D={duration}, n={index}, alpha={source_alpha}: {actual} vs {expected}")
                if duration == 30:
                    # Two one-frame titles make section boundaries on both fade
                    # ramps. Titles stay outside the sampled color regions.
                    def boundary(identifier,start):
                        return {"id":identifier,"text":"x","textSize":12,"textColor":"#000000","startFrame":start,
                                "sourceInFrame":0,"durationFrames":1,"volume":0,"transform":{"x":.98,"y":.02,"scale":1},"blocks":[]}
                    split=copy.deepcopy(whole);split["tracks"].append(track("boundaries","text",[boundary("a",3),boundary("b",26)]))
                    sectioned=Path(directory)/"sectioned.mp4";editor_render.render(split,{"source":asset},sectioned)
                    split_frames=self.frames(sectioned);self.assertEqual(len(split_frames),duration)
                    for index,(a,b) in enumerate(zip(frames,split_frames)):
                        for x,y in [(40,40),(240,140)]:
                            self.assertTrue(np.all(np.abs(a[y,x].astype(int)-b[y,x].astype(int))<=3),f"Section altered frame {index}")
                    # A later placement must use clip-local frame time, not the
                    # absolute project time, even through section boundaries.
                    shifted=copy.deepcopy(split)
                    shifted["tracks"][0]["clips"][0]["startFrame"]=15
                    for title in shifted["tracks"][1]["clips"]: title["startFrame"]+=15
                    shifted_path=Path(directory)/"shifted.mp4";editor_render.render(shifted,{"source":asset},shifted_path)
                    shifted_frames=self.frames(shifted_path);self.assertEqual(len(shifted_frames),45)
                    for index,reference in enumerate(frames):
                        for x,y in [(40,40),(240,140)]:
                            actual=shifted_frames[index+15][y,x]
                            self.assertTrue(np.all(np.abs(reference[y,x].astype(int)-actual.astype(int))<=3),f"Shifted fade frame {index}")

    def test_gray_caption_and_audio_are_preserved(self):
        source=ROOT/"worker/tests/fixtures/synthetic-delayed-audio.mp4"
        asset={"id":"source",**editor_render.probe(source,"synthetic.mp4"),"path":str(source),
               "captions":[{"startFrame":0,"endFrame":30,"text":"CAPTION"}]}
        blocks=[block(),fade(9),{"id":"zoom","blockId":"punch-in","version":1,"parameters":{}},
                {"id":"cap","blockId":"caption-pop","version":1,"parameters":{"color":"#FF0000","size":40,"x":.5,"y":.5}},
                {"id":"audio","blockId":"audio-fade","version":1,"parameters":{}}]
        with tempfile.TemporaryDirectory() as directory:
            out=Path(directory)/"fade.mp4";plain=Path(directory)/"plain.mp4"
            editor_render.render(project([clip(blocks=blocks)]),{"source":asset},out)
            editor_render.render(project([clip(blocks=[b for b in blocks if b["blockId"]!="visual-fade"])]),{"source":asset},plain)
            a,b=self.frames(out),self.frames(plain)
            for index in (0,15,29):
                for image in (a[index],b[index]):
                    blue,green,red=cv2.split(image)
                    self.assertGreater(int(((red>170)&(green<100)&(blue<100)).sum()),40,"Caption should stay red even while picture fades")
            def audio(path):
                return np.frombuffer(subprocess.check_output(["ffmpeg","-v","error","-i",str(path),"-map","0:a:0","-f","s16le","-acodec","pcm_s16le","-"]),dtype="<i2").astype(np.int32)
            actual,reference=audio(out),audio(plain)
            self.assertGreater(np.max(np.abs(actual)),100);self.assertEqual(len(actual),len(reference));self.assertLessEqual(np.max(np.abs(actual-reference)),1)

if __name__ == "__main__": unittest.main()
