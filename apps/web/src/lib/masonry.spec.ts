import { masonryColumns } from './masonry';

describe('masonryColumns', () => {
  it('reads left to right when tiles are equal', () => {
    expect(masonryColumns([1, 1, 1, 1, 1], 2)).toEqual([[0, 2, 4], [1, 3]]);
  });

  it('puts the next tile in the shorter column', () => {
    // A tall first tile: the next two go right until it is shorter.
    expect(masonryColumns([2, 1, 1, 1], 2)).toEqual([[0, 3], [1, 2]]);
  });

  it('never moves placed tiles when more are appended', () => {
    const first = [1.25, 1, 0.8, 1.1, 1];
    const before = masonryColumns(first, 2);
    const after = masonryColumns([...first, 1, 1.2, 0.9], 2);
    before.forEach((column, index) => expect(after[index].slice(0, column.length)).toEqual(column));
  });
});
