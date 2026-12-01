"""Read export sequentially; avoid Chromium's stale paused seeks near cuts.

Requires OpenCV in the test environment. The test fails explicitly when missing.
The browser fixture's 30 fps project output and blue background are deliberate.
"""
import json
import sys

import cv2
import numpy as np

video = cv2.VideoCapture(sys.argv[1])
if not video.isOpened():
    raise RuntimeError("Cannot decode caption test export")
fps = video.get(cv2.CAP_PROP_FPS)
if abs(fps - 30) > 0.001:
    raise AssertionError(f"Expected 30 fps export, got {fps}")
frames = {int(number) for number in sys.argv[2:]}
result = {}
for index in range(max(frames) + 1):
    ok, image = video.read()
    if not ok:
        raise AssertionError(f"Export ended before frame {index}")
    if index not in frames:
        continue
    if image.shape[:2] != (720, 1280):
        raise AssertionError(f"Unexpected frame size: {image.shape}")
    region = image[240:480, 250:1030]
    blue, green, red = (region[:, :, i] for i in range(3))
    yellow = (red > 180) & (green > 180) & (blue < 100)
    ys, xs = np.nonzero(yellow)
    result[index] = {
        "l": int(xs.min()) + 250 if xs.size else 1280,
        "r": int(xs.max()) + 250 if xs.size else -1,
        "top": int(ys.min()) + 240 if ys.size else 720,
        "bottom": int(ys.max()) + 240 if ys.size else -1,
        "count": int(xs.size),
        "blue": int(((red < 80) & (green < 80) & (blue > 180)).sum()),
    }
video.release()
print(json.dumps(result))
