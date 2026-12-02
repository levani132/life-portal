import { cleanAnalysis } from './progress-photos';

describe('cleanAnalysis (spec 055)', () => {
  it('keeps words, drops numbers with units, and bounds what the model said', () => {
    const clean = cleanAnalysis({
      summary: 'You look about 12% leaner and   4.5 kg lighter, with fuller shoulders.',
      bodyFat: 'lower',
      muscle: 'way more',
      areas: [{ area: 'Waist', change: 'down 3 cm' }, { area: '', change: 'nothing' }, 'junk', ...Array.from({ length: 6 }, (_, i) => ({ area: `A${i}`, change: 'same' }))],
      photoNotes: 'Different light.',
    });
    expect(clean.summary).toBe('You look about leaner and lighter, with fuller shoulders.');
    expect(clean).toMatchObject({ bodyFat: 'lower', muscle: 'unclear', photoNotes: 'Different light.' });
    expect(clean.areas[0]).toEqual({ area: 'Waist', change: 'down' });
    expect(clean.areas.length).toBeLessThanOrEqual(5);
  });

  it('says so when the model gave nothing usable', () => {
    expect(cleanAnalysis(null)).toEqual({ summary: 'No clear change could be seen.', bodyFat: 'unclear', muscle: 'unclear', areas: [] });
  });
});
