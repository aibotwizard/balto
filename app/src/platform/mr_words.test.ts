import { backFirstText } from './mr_words';

describe('UC-05 E1: who is back first', () => {
  const now = new Date('2026-11-21T10:00:00.000Z'); // a Saturday

  it('names the person and the moment, in Bern time', () => {
    expect(backFirstText({ backFirstName: 'Ana', backAt: '2026-11-23T08:00:00.000Z' }, now)).toMatch(/^Ana is back first: \S+ 0?9[:.]00/);
  });

  it('says so when nobody is known to come back', () => {
    expect(backFirstText({ backFirstName: null, backAt: null }, now)).toBe('Nobody is eligible to review');
  });
});
