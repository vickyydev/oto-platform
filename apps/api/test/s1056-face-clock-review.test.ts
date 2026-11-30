import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { expect, it } from 'vitest';

const app = fileURLToPath(new URL('../../oto-app/', import.meta.url));
const runner = fileURLToPath(
  new URL('../../oto-app/node_modules/tsx/dist/cli.mjs', import.meta.url),
);

it.skipIf(!existsSync(runner))(
  'SCRUM-1056 verifies tablet authentication, attendance, withdrawal and concurrent spending against a private database',
  async () => {
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [runner, 'tests/face-clock-pilot.check.ts'], {
        cwd: app,
        env: {
          ...process.env,
          DATABASE_URL: url,
          OBJECT_STORAGE: 'local',
          APP_ENV: 'dev',
          TZ: 'UTC',
          STORAGE_ENV_PREFIX: 'test',
          SESSION_SECRET: randomUUID(),
        },
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('eight simultaneous budget reservations');
    } finally {
      await drop();
    }
  },
  120_000,
);
