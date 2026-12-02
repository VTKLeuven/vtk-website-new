import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// De nachtelijke back-up (scripts/site-backup.sh) draait buiten de app en heeft
// twee stukken die stil fout kunnen gaan: ze ontsleutelt de S3-configuratie met
// een kopie van lib/secrets.ts (op de server draait geen node en dus geen
// TypeScript), en ze gooit oude back-ups weg.
const repoRoot = path.join(__dirname, '..', '..', '..');
const MASTER = 'test-master-secret-for-the-backup';

function s3Config(setting: unknown, env: Record<string, string> = {}): string[] {
  const output = execFileSync('node', [path.join(repoRoot, 'scripts/s3-config.cjs')], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      PATH: process.env.PATH ?? '',
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: MASTER,
      S3_SETTING_JSON: setting === null ? '' : JSON.stringify(setting),
      ...env,
    },
  });
  return output.trimEnd().split('\n');
}

describe('scripts/s3-config.cjs', () => {
  afterEach(() => vi.unstubAllEnvs());

  async function storedConfig() {
    vi.stubEnv('BETTER_AUTH_SECRET', MASTER);
    const { encryptSecret } = await import('@/lib/secrets');
    return {
      endpoint: 'https://fsn1.example.test',
      accessKeyId: 'key-from-db',
      secretAccessKeyEnc: encryptSecret('geheim/met+tekens='),
      bucket: 'bucket-from-db',
      region: 'nbg1',
      forcePathStyle: false,
    };
  }

  it('leest wat lib/secrets.ts versleutelde, en de database wint van de omgeving', async () => {
    expect(await storedConfig().then((v) => s3Config(v, { S3_BUCKET: 'env-bucket' }))).toEqual([
      'https://fsn1.example.test',
      'key-from-db',
      'geheim/met+tekens=',
      'bucket-from-db',
      'nbg1',
      'false',
    ]);
  });

  it('valt zonder rij terug op de omgeving', () => {
    const env = { S3_ENDPOINT: 'http://e', S3_ACCESS_KEY: 'a', S3_SECRET_KEY: 's', S3_BUCKET: 'b' };
    expect(s3Config(null, env)).toEqual(['http://e', 'a', 's', 'b', 'fsn1', 'true']);
  });

  it('stopt bij een geheim dat niet te ontsleutelen is, in plaats van een andere bucket te nemen', async () => {
    const stored = await storedConfig();
    const env = { S3_ENDPOINT: 'http://e', S3_ACCESS_KEY: 'a', S3_SECRET_KEY: 's', S3_BUCKET: 'b' };
    expect(() => s3Config(stored, { ...env, BETTER_AUTH_SECRET: 'ander' })).toThrow();
  });

  it('stopt wanneer er nergens een configuratie staat', () => {
    expect(() => s3Config(null)).toThrow();
  });
});

describe.skipIf(process.platform === 'win32')('runs_to_prune', () => {
  function prune(runs: string[], daily: string, monthly: string): string[] {
    return execFileSync(
      'bash',
      ['-c', 'source "$1/scripts/site-backup-lib.sh"; runs_to_prune "$2" "$3"', '_', repoRoot, daily, monthly],
      { encoding: 'utf8', input: runs.length ? `${runs.join('\n')}\n` : '' },
    )
      .split('\n')
      .filter(Boolean);
  }

  it('houdt elke nacht van de laatste tijd en daarvoor de eerste van elke maand', () => {
    const runs = [
      '2026-04-01_013000',
      '2026-05-01_013000',
      '2026-07-03_013000',
      '2026-07-04_013000',
      '2026-10-01_013000',
      '2026-10-31_013000',
      '2026-11-02_013000',
      '2026-11-03_013000',
      '2026-12-02_013000',
    ];
    // Vandaag 2 december: dagelijks vanaf 2 november, maandelijks vanaf 31 mei.
    expect(prune(runs, '2026-11-02', '2026-05-31')).toEqual([
      '2026-04-01_013000',
      '2026-05-01_013000',
      '2026-07-04_013000',
      '2026-10-31_013000',
    ]);
  });

  it('gooit de laatste nooit weg, hoe oud ook', () => {
    expect(prune(['2020-01-01_013000'], '2026-11-02', '2026-05-31')).toEqual([]);
    expect(prune([], '2026-11-02', '2026-05-31')).toEqual([]);
  });
});
