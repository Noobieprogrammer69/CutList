"""Private dissolve renderer experiments; public save/export remain gated.

All media is generated locally. OpenCV is optional for numeric pixel checks.
"""
import copy
import struct
import subprocess
import tempfile
import unittest
import zlib
from pathlib import Path

try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None

from worker import editor_render
from worker.tests.test_editor_grayscale import clip, project, track

ROOT=Path(__file__).resolve().parents[2]

def image(path,width,height,rgba):
    def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
    row=b'\x00'+bytes(rgba)*width
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',width,height,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(row*height))+chunk(b'IEND',b''))

def dissolve(a='a',b='b',duration=9):
    return {'id':'dissolve','kind':'cross-dissolve','version':1,'fromClipId':a,'toClipId':b,'durationFrames':duration}

def layer(identifier,asset,start,duration,source=0,blocks=None,transform=None):
    c=clip(asset,blocks=blocks if blocks is not None else []);c.update(id=identifier,startFrame=start,durationFrames=duration,sourceInFrame=source,volume=0)
    if transform is not None:c['transform']=transform
    return c

def decode(path):
    cap=cv2.VideoCapture(str(path)); frames=[]
    while True:
        ok,frame=cap.read()
        if not ok:break
        frames.append(frame)
    cap.release();return frames

@unittest.skipUnless(cv2 is not None,'OpenCV is required for optional transition pixel checks')
class TransitionRender(unittest.TestCase):
    def test_transparent_letterboxed_previews_and_section_boundaries(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); paths=[root/'a.png',root/'b.png',root/'top.png']
            image(paths[0],320,180,(255,0,0,128));image(paths[1],90,90,(0,255,0,128));image(paths[2],320,180,(0,0,255,255))
            assets={key:{'id':key,**editor_render.probe(path,path.name),'path':str(path)} for key,path in zip(('source','second','upper'),paths)}
            a=layer('a','source',0,30);b=layer('b','second',30,30)
            graph=project([a,b]);graph['tracks'][0]['transitions']=[dissolve()]
            # Upper layer remains above both sides; titles cause section splits
            # during and after the transition without covering sampled pixels.
            upper=layer('upper-clip','upper',0,60,transform={'x':.12,'y':.12,'scale':.15})
            graph['tracks'].append(track('upper-track','video',[upper]))
            def title(id,start):return {'id':id,'text':'x','textColor':'#000000','textSize':12,'startFrame':start,'sourceInFrame':0,'durationFrames':1,'volume':0,'transform':{'x':.98,'y':.02,'scale':1},'blocks':[]}
            split=copy.deepcopy(graph);split['tracks'].append(track('boundary','text',[title('t1',24),title('t2',27)]))
            outputs=[root/'whole.mp4',root/'split.mp4']
            for g,out in zip((graph,split),outputs):editor_render.render(g,assets,out,_experimental_transitions=True)
            whole,fragmented=map(decode,outputs);self.assertEqual((len(whole),len(fragmented)),(60,60))
            # A red half-alpha over cyan gives grey. B is square half-alpha
            # green over cyan at center and only cyan in its side margins.
            for f in [20,21,22,24,25,27,28,29,30,31]:
                opacity=max(0,min(1,(f-21+.5)/9))
                for x,y,after in [(160,90,np.array([0,255,127])),(30,90,np.array([0,255,255]))]:
                    expected=(1-opacity)*np.array([127,127,127])+opacity*after
                    for label,frames in [('whole',whole),('split',fragmented)]:
                        actual=frames[f][y,x][::-1].astype(int)
                        self.assertTrue(np.all(np.abs(actual-expected)<=14),f'{label} frame {f} ({x},{y}): {actual} expected {expected}')
                    self.assertTrue(np.all(np.abs(whole[f][y,x].astype(int)-fragmented[f][y,x].astype(int))<=4),f'section changed frame {f}')
                top=whole[f][20,38][::-1];self.assertTrue(int(top[2])>200 and int(top[0])<40,f'upper layer lost: {top}')

    def test_audio_and_captions_hard_cut_at_seam(self):
        source=ROOT/'worker/tests/fixtures/synthetic-delayed-audio.mp4'
        base=editor_render.probe(source,'synthetic.mp4')
        assets={'source':{'id':'source',**base,'path':str(source),'captions':[{'startFrame':0,'endFrame':30,'text':'AAAA'}]},
                'second':{'id':'second',**base,'path':str(source),'captions':[{'startFrame':9,'endFrame':39,'text':'BBBB'}]}}
        def caption(id,color):return {'id':id,'blockId':'caption-pop','version':1,'parameters':{'color':color,'size':40,'x':.5,'y':.5}}
        a=layer('a','source',0,30,blocks=[caption('ca','#FF0000')]);a['volume']=1
        b=layer('b','second',30,30,source=9,blocks=[caption('cb','#FFFF00')]);b['volume']=1
        graph=project([a,b]);graph['tracks'][0]['transitions']=[dissolve()];plain=copy.deepcopy(graph);plain['tracks'][0]['transitions']=[]
        with tempfile.TemporaryDirectory() as d:
            fading=Path(d)/'fading.mp4';normal=Path(d)/'normal.mp4'
            editor_render.render(graph,assets,fading,_experimental_transitions=True);editor_render.render(plain,assets,normal)
            frames=decode(fading)
            for frame,color in [(25,'red'),(29,'red'),(30,'yellow'),(35,'yellow')]:
                blue,green,red=cv2.split(frames[frame]);mask=(red>170)&(blue<100)&((green<100) if color=='red' else (green>170))
                self.assertGreater(int(mask.sum()),20,f'{color} caption missing at frame {frame}')
            def pcm(path):return np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-map','0:a:0','-f','s16le','-acodec','pcm_s16le','-']),dtype='<i2').astype(np.int32)
            actual,reference=pcm(fading),pcm(normal);self.assertEqual(len(actual),len(reference));self.assertGreater(np.max(np.abs(actual)),100)
            self.assertLessEqual(np.max(np.abs(actual-reference)),2,'incoming audio must not play during visual pre-roll')

    def test_video_preroll_uses_real_source_frames_and_continues_at_seam(self):
        source=ROOT/'worker/tests/fixtures/synthetic-variable-fps.webm'
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);a_path=root/'red.png';image(a_path,320,180,(255,0,0,255))
            assets={'source':{'id':'source',**editor_render.probe(a_path,'red.png'),'path':str(a_path)},
                    'second':{'id':'second',**editor_render.probe(source,'synthetic.webm'),'path':str(source)}}
            # Real VFR fixture's sampled frames change color around its
            # measured 450ms timestamp; reference is decoded independently.
            reference=project([layer('ref','second',0,45)])
            path=root/'reference.mp4';editor_render.render(reference,assets,path); b_frames=decode(path)
            self.assertGreater(int(b_frames[11][90,160][1]),150)
            self.assertGreater(int(b_frames[14][90,160][0]),150)
            for duration in (1,9):
                a=layer('a','source',0,30);b=layer('b','second',30,30,source=20)
                graph=project([a,b]);graph['tracks'][0]['transitions']=[dissolve(duration=duration)]
                path=root/f'transition-{duration}.mp4';editor_render.render(graph,assets,path,_experimental_transitions=True)
                frames=decode(path);self.assertEqual(len(frames),60)
                for f in range(30-duration,30):
                    weight=(f-(30-duration)+.5)/duration
                    incoming=b_frames[20+f-30][90,160][::-1].astype(float)
                    expected=(1-weight)*np.array([255,0,0])+weight*incoming
                    actual=frames[f][90,160][::-1].astype(float)
                    self.assertTrue(np.all(np.abs(actual-expected)<=14),f'T={duration} frame {f}: {actual} vs {expected}')
                self.assertTrue(np.all(np.abs(frames[30][90,160].astype(int)-b_frames[20][90,160].astype(int))<=8))

    def test_public_export_remains_gated(self):
        graph=project([layer('a','source',0,30),layer('b','second',30,30)])
        graph['tracks'][0]['transitions']=[dissolve()]
        assets={'source':{'kind':'image','durationFrames':300,'hasAudio':False,'captions':[]},'second':{'kind':'image','durationFrames':300,'hasAudio':False,'captions':[]}}
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaisesRegex(ValueError,'not available for export yet'):editor_render.render(graph,assets,Path(d)/'out.mp4')

if __name__=='__main__':unittest.main()
