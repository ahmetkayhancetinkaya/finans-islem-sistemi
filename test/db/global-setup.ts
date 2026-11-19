import { execSync } from 'child_process';
import { join } from 'path';
import { loadTestEnv } from './test-env';

/** Testlerden önce bir kez çalışır: test veritabanına bekleyen migration'ları uygular. */
export default function globalSetup(): void {
  loadTestEnv();
  execSync('npx prisma migrate deploy', {
    cwd: join(__dirname, '..', '..'),
    env: process.env,
    stdio: 'inherit',
  });
}
