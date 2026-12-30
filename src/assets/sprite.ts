import sprite from './sprite.json';

// The 16×16 pixel robot, as one rect per run of same-coloured pixels.
export const SPRITE_RECTS = sprite.rows.flatMap((row, y) => {
  const runs: { x: number; y: number; w: number; fill: string }[] = [];
  for (let x = 0; x < row.length; ) {
    const ch = row[x]!;
    let end = x + 1;
    while (row[end] === ch) end++;
    if (ch !== '.') runs.push({ x, y, w: end - x, fill: (sprite.palette as Record<string, string>)[ch]! });
    x = end;
  }
  return runs;
});

export const spriteSvg = (size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${SPRITE_RECTS.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="1" fill="${r.fill}"/>`).join('')}</svg>`;
