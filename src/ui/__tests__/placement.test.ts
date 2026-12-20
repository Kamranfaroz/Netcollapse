import { describe, expect, it } from 'vitest';
import type { NodeKind } from '../../sim';
import { validateAttackerPlacement, validateNodePlacement, type StagePoint } from '../placement';

function makeFullLayout(): {
  pos: Map<string, StagePoint>;
  kinds: Map<string, NodeKind>;
} {
  const pos = new Map<string, StagePoint>([
    ['source', { x: 76, y: 215 }],
    ['dns', { x: 205, y: 215 }],
    ['waf', { x: 332, y: 215 }],
    ['lb', { x: 468, y: 215 }],
    ['api-1', { x: 616, y: 150 }],
    ['api-2', { x: 616, y: 280 }],
    ['cache', { x: 768, y: 120 }],
    ['db', { x: 904, y: 120 }],
    ['external', { x: 836, y: 315 }],
  ]);
  const kinds = new Map<string, NodeKind>([
    ['source', 'source'],
    ['dns', 'dns'],
    ['waf', 'waf'],
    ['lb', 'lb'],
    ['api-1', 'api'],
    ['api-2', 'api'],
    ['cache', 'cache'],
    ['db', 'db'],
    ['external', 'external'],
  ]);
  return { pos, kinds };
}

describe('validateNodePlacement', () => {
  it('accepts valid positions across all 8 node kinds', () => {
    const { pos, kinds } = makeFullLayout();
    for (const [id, pt] of pos.entries()) {
      const kind = kinds.get(id)!;
      const res = validateNodePlacement(id, kind, pt, pos, kinds);
      expect(res.valid, `${id} should be valid at (${pt.x}, ${pt.y})`).toBe(true);
    }
  });

  it('rejects out-of-order architectural placements with clear reasons and valid recovery points', () => {
    const { pos, kinds } = makeFullLayout();
    const cases: Array<{ id: string; badPos: StagePoint }> = [
      { id: 'db', badPos: { x: 400, y: 215 } },
      { id: 'cache', badPos: { x: 920, y: 120 } },
      { id: 'cache', badPos: { x: 500, y: 120 } },
      { id: 'lb', badPos: { x: 740, y: 215 } },
      { id: 'waf', badPos: { x: 560, y: 215 } },
      { id: 'dns', badPos: { x: 60, y: 215 } },
      { id: 'source', badPos: { x: 260, y: 215 } },
      { id: 'external', badPos: { x: 180, y: 300 } },
      { id: 'api-1', badPos: { x: 300, y: 150 } },
      { id: 'api-1', badPos: { x: 860, y: 150 } },
    ];

    for (const c of cases) {
      const kind = kinds.get(c.id)!;
      const res = validateNodePlacement(c.id, kind, c.badPos, pos, kinds);
      expect(res.valid, `${c.id} at (${c.badPos.x}, ${c.badPos.y}) should be invalid`).toBe(false);
      expect(res.reason && res.reason.length > 10).toBe(true);
      expect(res.suitablePlace && res.suitablePlace.length > 5).toBe(true);

      const recheck = validateNodePlacement(c.id, kind, res.suggestedPos, pos, kinds);
      expect(
        recheck.valid,
        `suggestedPos (${res.suggestedPos.x}, ${res.suggestedPos.y}) for ${c.id} must be valid`,
      ).toBe(true);
    }
  });

  it('rejects overlapping nodes and pushes to a non-overlapping valid position', () => {
    const { pos, kinds } = makeFullLayout();
    const res = validateNodePlacement('api-1', 'api', { x: 616, y: 270 }, pos, kinds);
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('Too close');
    const recheck = validateNodePlacement('api-1', 'api', res.suggestedPos, pos, kinds);
    expect(recheck.valid).toBe(true);
    expect(Math.hypot(res.suggestedPos.x - 616, res.suggestedPos.y - 280)).toBeGreaterThanOrEqual(64);
  });

  it('finds valid suggested positions even in a dense 6-API topology', () => {
    const pos = new Map<string, StagePoint>([
      ['source', { x: 76, y: 215 }],
      ['lb', { x: 420, y: 215 }],
      ['api-1', { x: 600, y: 70 }],
      ['api-2', { x: 600, y: 138 }],
      ['api-3', { x: 600, y: 206 }],
      ['api-4', { x: 600, y: 274 }],
      ['api-5', { x: 600, y: 342 }],
      ['api-6', { x: 660, y: 170 }],
      ['db', { x: 880, y: 215 }],
    ]);
    const kinds = new Map<string, NodeKind>([
      ['source', 'source'],
      ['lb', 'lb'],
      ['api-1', 'api'],
      ['api-2', 'api'],
      ['api-3', 'api'],
      ['api-4', 'api'],
      ['api-5', 'api'],
      ['api-6', 'api'],
      ['db', 'db'],
    ]);

    const res = validateNodePlacement('api-6', 'api', { x: 600, y: 210 }, pos, kinds);
    expect(res.valid).toBe(false);
    const recheck = validateNodePlacement('api-6', 'api', res.suggestedPos, pos, kinds);
    expect(recheck.valid).toBe(true);
  });
});

describe('validateAttackerPlacement', () => {
  it('rejects backend placement for Password Stealer and recovers to public edge', () => {
    const { pos, kinds } = makeFullLayout();
    const res = validateAttackerPlacement('stealer', { x: 700, y: 200 }, pos, kinds);
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('Password Stealer');
    expect(res.suitablePlace).toContain('Public Edge');
    expect(validateAttackerPlacement('stealer', res.suggestedPos, pos, kinds).valid).toBe(true);
  });

  it('rejects backend placement for Evil Botnet and recovers to public edge', () => {
    const { pos, kinds } = makeFullLayout();
    const res = validateAttackerPlacement('botnet', { x: 820, y: 120 }, pos, kinds);
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('Evil Botnet');
    expect(validateAttackerPlacement('botnet', res.suggestedPos, pos, kinds).valid).toBe(true);
  });
});
