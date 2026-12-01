# Synthetic seek test fixtures

These files contain only generated test patterns and no user recordings.

`synthetic-variable-fps.webm` is an 829-byte VP8 WebM generated with
Chromium `MediaRecorder` and `canvas.captureStream(0)`. A 160×90 canvas was
filled in turn with red, green, blue, yellow and magenta, calling
`requestFrame()` after each fill and waiting approximately 150 ms, 300 ms,
3500 ms, 300 ms and 200 ms respectively before stopping the recording. The
resulting presentation timestamps are 0, 150, 450, 3952 and 4251 ms; tests
use the measured timestamps rather than assuming timer accuracy. The long blue
frame tests retaining a frame that spans a seek.

`synthetic-delayed-audio.mp4` was generated on Linux using GStreamer's synthetic
moving-ball video and 440 Hz sine sources. The audio source has a 500 ms
timestamp offset. The following command made the intermediate Ogg file:

```sh
gst-launch-1.0 -q oggmux name=mux ! filesink location=/tmp/ogg-delayed-motion.ogv \
  videotestsrc pattern=ball num-buffers=60 ! video/x-raw,width=160,height=90,framerate=30/1 ! theoraenc ! queue ! mux. \
  audiotestsrc wave=sine freq=440 num-buffers=70 samplesperbuffer=1024 timestamp-offset=500000000 ! \
  audio/x-raw,rate=48000 ! audioconvert ! vorbisenc ! queue ! mux.
```

It was converted to H.264/AAC using the FFmpeg skill:

```sh
python3 /home/jover/.agents/skills/ffmpeg-skill/scripts/export.py /tmp/ogg-delayed-motion.ogv \
  --preset youtube --no-scale --no-normalize -o /tmp/mp4-delayed-motion.mp4 --json-brief
```

The generated MP4's measured video start is 0 and audio start is 0.478667 s,
including AAC priming. The 0.5-second gap is intentional. Loudness is outside
the YouTube delivery recommendation because this is a short test tone, not a
delivery file. Regeneration may yield slightly different timestamps or pixels;
update test expectations from measured timestamps when regenerating.
