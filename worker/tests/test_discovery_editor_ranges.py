"""Pure conversion tests; no user media or editor writes."""
import copy
import unittest
from worker.editing import edit_clip
from worker.discovery_editor_ranges import prepare_discovery_frames


class DiscoveryEditorRanges(unittest.TestCase):
    def test_cues_keep_source_order_overlap_provenance_and_report_loss(self):
        result = {'caption_source': 'automatic', 'cues': [
            {'start': .1, 'end': .4, 'text': 'First'},
            {'start': .2, 'end': .5, 'text': 'Overlapping'},
            {'start': .6, 'end': .601, 'text': 'Too short'},
            {'start': .9, 'end': 1.2, 'text': 'Trimmed at source'},
            {'start': 2, 'end': 2.1, 'text': 'Outside'},
        ]}
        output = prepare_discovery_frames(result, 30)
        self.assertEqual(output['captions'], [
            {'startFrame': 3, 'endFrame': 12, 'text': 'First'},
            {'startFrame': 6, 'endFrame': 15, 'text': 'Overlapping'},
            {'startFrame': 27, 'endFrame': 30, 'text': 'Trimmed at source'}])
        self.assertEqual((output['captionSource'], output['droppedCues'], output['clippedIntervals']), ('automatic', 2, 1))

    def test_rank_and_cut_gaps_are_preserved_and_clip_edits_flagged(self):
        output = prepare_discovery_frames({'clips': [
            {'id': 7, 'start': 0, 'end': .7, 'revision': 2, 'captions': [{'text': 'corrected'}],
             'segments': [{'start': 0, 'end': .2}, {'start': .4, 'end': .7}]},
            {'id': 2, 'start': .7, 'end': 1},
        ]}, 30)
        self.assertEqual(output['clips'], [
            {'id': 7, 'ranges': [{'sourceInFrame': 0, 'durationFrames': 6}, {'sourceInFrame': 12, 'durationFrames': 9}], 'clipCaptionsProvided': True, 'clipCaptionsEmpty': False, 'clipEdited': True, 'clippedIntervals': 0},
            {'id': 2, 'ranges': [{'sourceInFrame': 21, 'durationFrames': 9}], 'clipCaptionsProvided': False, 'clipCaptionsEmpty': False, 'clipEdited': False, 'clippedIntervals': 0}])

    def test_collapsed_segment_discards_whole_clip_not_just_part(self):
        output = prepare_discovery_frames({'clips': [{'id': 1, 'segments': [
            {'start': 0, 'end': .001}, {'start': .5, 'end': 1}]}]}, 30)
        self.assertEqual(output['clips'], [])
        self.assertEqual(output['droppedClips'], 1)

    def test_empty_captions_and_partial_clipping_are_explicit(self):
        output = prepare_discovery_frames({'clips': [
            {'id': 1, 'start': .8, 'end': 1.2, 'revision': 1, 'captions': []},
            {'id': 2, 'start': .1, 'end': .2},
        ]}, 30)
        first, second = output['clips']
        self.assertTrue(first['clipCaptionsProvided'] and first['clipCaptionsEmpty'] and first['clipEdited'])
        self.assertEqual(first['clippedIntervals'], 1)
        self.assertFalse(second['clipCaptionsProvided'])
        self.assertFalse(second['clipCaptionsEmpty'])

    def test_real_discovery_edit_fixture_keeps_provenance_and_does_not_infer_caption_edit(self):
        # Adapted from test_power's retained-interval and caption fixture.
        # A title/style-only edit increments revision but does not prove that
        # any caption was corrected. Do not promote clip cues to global cues.
        original = {'id': 4, 'start': 0, 'end': 12, 'revision': 0,
                    'segments': [{'start': 0, 'end': 2}, {'start': 10, 'end': 12}],
                    'captions': [{'start': 0, 'end': 2, 'text': 'setup'},
                                 {'start': 3, 'end': 7, 'text': 'mistake'},
                                 {'start': 10, 'end': 12, 'text': 'payoff'}],
                    'boundary_note': 'Editor-adjusted boundaries'}
        for provenance in ('sample', 'uploaded', 'automatic'):
            with self.subTest(provenance=provenance):
                result = {'duration': 12, 'maximum': 5, 'caption_source': provenance,
                          'cues': copy.deepcopy(original['captions']), 'clips': [copy.deepcopy(original)]}
                result['clips'][0] = edit_clip(result, 4, {'revision': 0, 'title': 'Changed title',
                    'caption_style': {'size': 28}, 'burn_captions': True})
                before = copy.deepcopy(result)
                output = prepare_discovery_frames(result, 360)
                self.assertEqual(result, before, 'conversion must never rewrite discovery edits')
                self.assertEqual(output['captionSource'], provenance)
                self.assertEqual(output['clips'][0]['ranges'], [
                    {'sourceInFrame': 0, 'durationFrames': 60},
                    {'sourceInFrame': 300, 'durationFrames': 60}])
                self.assertTrue(output['clips'][0]['clipEdited'])
                self.assertTrue(output['clips'][0]['clipCaptionsProvided'])
                self.assertNotIn('captionEdited', output['clips'][0])
                self.assertEqual([cue['text'] for cue in output['captions']], ['setup', 'mistake', 'payoff'])

    def test_invalid_untrusted_data_is_rejected(self):
        for result in [
            {'cues': [{'start': True, 'end': 1, 'text': 'x'}]},
            {'cues': [{'start': 0, 'end': 10**1000, 'text': 'x'}]},
            {'cues': [{'start': 0, 'end': float('nan'), 'text': 'x'}]},
            {'cues': [{'start': 0, 'end': 1, 'text': 'x' * 10001}]},
            {'cues': [{'start': 0, 'end': 1, 'text': '😀' * 5001}]},
            {'clips': [{'id': 1, 'segments': [{'start': .5, 'end': 1}, {'start': .4, 'end': .8}]}]},
            {'clips': [{'id': 1, 'segments': []}]},
            {'clips': [{'id': 1, 'start': 0, 'end': 1, 'revision': True}]},
            {'clips': [{'id': 1, 'start': 0, 'end': 1, 'captions': None}]},
            {'caption_source': 'invented'},
        ]:
            with self.subTest(result=result), self.assertRaises(ValueError):
                prepare_discovery_frames(result, 30)
        for duration in [0, True, 30.0, 16 * 3600 * 30 + 1]:
            with self.subTest(duration=duration), self.assertRaises(ValueError):
                prepare_discovery_frames({}, duration)


if __name__ == '__main__':
    unittest.main()
