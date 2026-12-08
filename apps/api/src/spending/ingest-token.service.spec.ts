import { model } from 'mongoose';
import { IngestTokenService, toTokenSummary } from './ingest-token.service';
import { IngestTokenSchema } from './spending.schemas';

/** LP-241: a token response carries what the page shows, never the stored hash or the owner. */
const TokenModel = model('IngestTokenSpec', IngestTokenSchema);

function row(extra: Record<string, unknown> = {}) {
  return new TokenModel({
    userId: 'user-1',
    label: 'iPhone',
    expiresAt: '2027-01-01',
    secretHash: '$2a$12$abcdefghijklmnopqrstuv',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-02T10:00:00Z'),
    ...extra,
  });
}

describe('toTokenSummary', () => {
  it('returns only the fields the page needs', () => {
    const doc = row({ lastUsedAt: '2026-12-05' });
    const summary = toTokenSummary(doc);
    expect(summary).toEqual({
      id: String(doc._id),
      label: 'iPhone',
      expiresAt: '2027-01-01',
      lastUsedAt: '2026-12-05',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T10:00:00.000Z',
    });
    expect(JSON.stringify(summary)).not.toContain('$2a$');
    expect(summary).not.toHaveProperty('secretHash');
    expect(summary).not.toHaveProperty('userId');
  });
});

describe('IngestTokenService responses', () => {
  const stored = row({ revokedAt: '2026-12-06' });
  const tokens = {
    find: () => ({ sort: async () => [stored] }),
    create: async (fields: Record<string, unknown>) => row(fields),
    findOneAndUpdate: async () => stored,
  };
  const service = new IngestTokenService(tokens as never);

  it('lists, creates and revokes without the hash', async () => {
    const listed = await service.list('user-1');
    const created = await service.create('user-1', 'iPhone', '2027-01-01');
    const revoked = await service.revoke('user-1', String(stored._id), '2026-12-06');

    for (const body of [listed[0], created, revoked]) {
      expect(body).not.toHaveProperty('secretHash');
      expect(body).not.toHaveProperty('userId');
    }
    expect(listed[0].revokedAt).toBe('2026-12-06');
    expect(created.token).toMatch(/^lp_[0-9a-f]{24}_/);
  });
});
