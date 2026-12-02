"""Convert discovery snapshots into reviewable editor source-frame data.

This pure, deliberately unconnected helper performs no authorization, IO or
project mutation. Its eventual caller must use an owner-authorized, immutable
snapshot of a completed job associated with the imported original. Clip-level
caption edits are intentionally not treated as corrections to the global cues.
"""
import math

FPS = 30
MAX_FRAMES = 16 * 3600 * FPS


def _seconds(value):
    if type(value) not in (int, float) or not 0 <= value <= MAX_FRAMES / FPS or not math.isfinite(value):
        raise ValueError('Discovery times must be finite and within 16 hours.')
    return value


def _interval(value, duration):
    if not isinstance(value, dict):
        raise ValueError('Invalid discovery interval.')
    start, end = _seconds(value.get('start')), _seconds(value.get('end'))
    if end <= start:
        raise ValueError('Discovery intervals must have positive duration.')
    # Match the existing editor caption import's nearest-frame rounding.
    a, b = round(start * FPS), round(end * FPS)
    if a >= duration or b <= a:
        return None, False
    clipped = b > duration
    return {'sourceInFrame': a, 'durationFrames': min(b, duration) - a}, clipped


def prepare_discovery_frames(result, duration_frames):
    """Convert source cues and ranked clips, reporting dropped/trimmed data.

    Output ranges are half-open integer frames. Timing is quantized to the
    nearest 1/30 second; it does not imply word- or frame-accurate recognition.
    Cues remain in input order, including any overlaps. Multiple retained
    segments remain separate and never fill a cut-out gap. All inputs are
    validated atomically; individually collapsed/outside intervals are counted.
    """
    if type(duration_frames) is not int or not 0 < duration_frames <= MAX_FRAMES or not isinstance(result, dict):
        raise ValueError('Invalid editor source duration or discovery result.')
    cues, clips = result.get('cues', []), result.get('clips', [])
    if not isinstance(cues, list) or len(cues) > 50000 or not isinstance(clips, list) or len(clips) > 10000:
        raise ValueError('Discovery result exceeds the supported cue or clip limit.')
    source = result.get('caption_source')
    if source not in (None, 'sample', 'uploaded', 'automatic'):
        raise ValueError('Unsupported discovery transcript source.')
    out_cues, out_clips = [], []
    dropped_cues = dropped_clips = clipped_intervals = 0
    for cue in cues:
        interval, clipped = _interval(cue, duration_frames)
        text = cue.get('text')
        if not isinstance(text, str) or not text.strip() or len(text.encode('utf-16-le', 'surrogatepass')) // 2 > 10000:
            raise ValueError('Invalid discovery cue text.')
        if interval is None:
            dropped_cues += 1
            continue
        clipped_intervals += int(clipped)
        out_cues.append({'startFrame': interval['sourceInFrame'],
                         'endFrame': interval['sourceInFrame'] + interval['durationFrames'], 'text': text})
    for clip in clips:
        if not isinstance(clip, dict):
            raise ValueError('Invalid discovery clip.')
        clip_id = clip.get('id')
        if not ((type(clip_id) is int and 0 <= clip_id <= 1000000) or (isinstance(clip_id, str) and 0 < len(clip_id) <= 100)):
            raise ValueError('Invalid discovery clip identifier.')
        parts = clip.get('segments')
        if parts is None:
            parts = [clip]
        if not isinstance(parts, list) or not 1 <= len(parts) <= 16:
            raise ValueError('A discovery clip needs 1–16 retained intervals.')
        ranges = []
        previous_end = 0
        failed = False
        clipped_parts = 0
        for part in parts:
            interval, clipped = _interval(part, duration_frames)
            if _seconds(part['start']) < previous_end:
                raise ValueError('Discovery clip intervals must be ordered and non-overlapping.')
            previous_end = _seconds(part['end'])
            if interval is None:
                failed = True
            else:
                ranges.append(interval)
                clipped_parts += int(clipped)
        # Do not silently turn an edited multi-part cut into a different cut.
        if failed:
            dropped_clips += 1
            continue
        clipped_intervals += clipped_parts
        revision = clip.get('revision', 0)
        if type(revision) is not int or revision < 0:
            raise ValueError('Invalid discovery clip revision.')
        # Preserve absent vs intentionally empty caption lists. These flags do
        # not copy clip-level edits; callers must disclose or preserve them.
        clip_captions = clip.get('captions')
        if 'captions' in clip and not isinstance(clip_captions, list):
            raise ValueError('Invalid discovery clip captions.')
        out_clips.append({'id': clip_id, 'ranges': ranges,
                          'clipCaptionsProvided': 'captions' in clip,
                          'clipCaptionsEmpty': clip_captions == [] if 'captions' in clip else False,
                          'clipEdited': revision > 0, 'clippedIntervals': clipped_parts})
    return {'captions': out_cues, 'captionSource': source, 'clips': out_clips,
            'droppedCues': dropped_cues, 'droppedClips': dropped_clips,
            'clippedIntervals': clipped_intervals, 'timing': 'nearest-30fps-source-frames'}
