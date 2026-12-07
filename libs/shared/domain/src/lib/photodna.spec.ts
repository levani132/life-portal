import { KNOWN_ABUSE_MATCH, PhotoDnaAnswerError, imageHoldCategories, photoDnaBatches, readMatchHashAnswer } from '../index';

/** Microsoft's answer to their own test hash (owner's test call, 2026-12-07). */
const TEST_MATCH = {
  TrackingId: 'EUS_test',
  MatchResults: [
    {
      Status: { Code: 3000, Description: 'OK', Exception: null },
      ContentId: null,
      IsMatch: true,
      MatchDetails: {
        AdvancedInfo: [],
        MatchFlags: [{ AdvancedInfo: [{ Key: 'MatchId', Value: '7469692' }], Source: 'Test', Violations: ['A1'], MatchDistance: 182 }],
      },
      XPartnerCustomerId: null,
      TrackingId: 'EUS_test',
    },
  ],
};
const clean = { Status: { Code: 3000, Description: 'OK' }, IsMatch: false, MatchDetails: { MatchFlags: [] } };

it('reads a match with its source, category, id and distance', () => {
  expect(readMatchHashAnswer(TEST_MATCH, 1)).toEqual([
    { index: 0, source: 'Test', violations: ['A1'], matchId: '7469692', distance: 182, trackingId: 'EUS_test' },
  ]);
});

it('finds nothing in clean photos, and places a match by its batch', () => {
  expect(readMatchHashAnswer({ MatchResults: [clean, clean] }, 2)).toEqual([]);
  expect(readMatchHashAnswer({ MatchResults: [clean, TEST_MATCH.MatchResults[0]] }, 2, 5).map((m) => m.index)).toEqual([6]);
});

it('never takes an unchecked photo as clean', () => {
  expect(() => readMatchHashAnswer({ MatchResults: [{ ...clean, Status: { Code: 3004 } }] }, 1)).toThrow(PhotoDnaAnswerError);
  expect(() => readMatchHashAnswer({ MatchResults: [clean] }, 2)).toThrow(PhotoDnaAnswerError);
  expect(() => readMatchHashAnswer({}, 1)).toThrow(PhotoDnaAnswerError);
  expect(() => readMatchHashAnswer(null, 1)).toThrow(PhotoDnaAnswerError);
});

it('keeps a match without details', () => {
  expect(readMatchHashAnswer({ MatchResults: [{ Status: { Code: 3000 }, IsMatch: true }] }, 1)).toEqual([{ index: 0, source: 'unknown', violations: [] }]);
});

it('sends at most five hashes a request', () => {
  expect(photoDnaBatches([1, 2, 3, 4, 5, 6, 7]).map((b) => [b.offset, b.items.length])).toEqual([
    [0, 5],
    [5, 2],
  ]);
});

it('a known-image match holds the post', () => {
  expect(imageHoldCategories([KNOWN_ABUSE_MATCH])).toEqual([KNOWN_ABUSE_MATCH]);
});
