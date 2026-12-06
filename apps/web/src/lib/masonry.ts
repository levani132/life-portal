/**
 * A wall of tiles in columns, filled in reading order: each tile goes to the column that is
 * shortest so far (by its expected height), so early items sit near the top, the columns stay
 * even, and appending more tiles never moves the ones already placed (owner, 2026-12-06: CSS
 * columns filled the left column first, so loading more reshuffled the whole grid).
 *
 * `heights` are relative (a tile's height for a width of 1). Returns the item indices per column.
 */
export function masonryColumns(heights: number[], columns: number): number[][] {
  const count = Math.max(1, Math.floor(columns));
  const placed: number[][] = Array.from({ length: count }, () => []);
  const filled = new Array<number>(count).fill(0);
  heights.forEach((height, index) => {
    let shortest = 0;
    // Ties go to the leftmost column, so equal tiles read left to right.
    for (let column = 1; column < count; column += 1) if (filled[column] < filled[shortest] - 1e-9) shortest = column;
    placed[shortest].push(index);
    filled[shortest] += Math.max(0, height);
  });
  return placed;
}
