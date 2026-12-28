import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MiniBoard } from '../../src/components/MiniBoard';
import { START_FEN } from '../../src/core/chess/positionKey';

describe('MiniBoard', () => {
  it('renders 64 squares and 32 pieces from starting FEN oriented for White or Black', () => {
    const whiteSvg = renderToStaticMarkup(createElement(MiniBoard, { fen: START_FEN, orientation: 'w' }));
    expect(whiteSvg).toContain('aria-label="Chess position (White view)"');
    expect((whiteSvg.match(/<rect /g) ?? []).length).toBe(64);
    expect((whiteSvg.match(/<text /g) ?? []).length).toBe(32);
    // White king starts on e1 -> row 7 (y=75.4) in White orientation
    expect(whiteSvg).toContain('x="45" y="75.4"');

    const blackSvg = renderToStaticMarkup(createElement(MiniBoard, { fen: START_FEN, orientation: 'b' }));
    expect(blackSvg).toContain('aria-label="Chess position (Black view)"');
    // White king flips to row 0 (y=5.4), col 3 (x=35) in Black orientation
    expect(blackSvg).toContain('x="35" y="5.4"');
  });
});
