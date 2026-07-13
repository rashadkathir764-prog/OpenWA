import { readFileSync } from 'fs';
import { join } from 'path';

describe('production Dockerfile dependency-install contract', () => {
  it('disables Puppeteer implicit browser downloads before production npm ci', () => {
    const dockerfile = readFileSync(join(process.cwd(), 'Dockerfile'), 'utf8');
    const skipDownload = dockerfile.indexOf('ENV PUPPETEER_SKIP_DOWNLOAD=true');
    const productionInstall = dockerfile.indexOf('RUN npm ci --omit=dev');

    expect(skipDownload).toBeGreaterThanOrEqual(0);
    expect(skipDownload).toBeLessThan(productionInstall);
  });
});
