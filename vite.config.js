import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

let gitSha = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : '';
if (!gitSha) {
  try {
    gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    gitSha = 'dev';
  }
}

export default defineConfig({
  base: '/carroyal/',
  define: {
    __APP_VERSION__: JSON.stringify(`v${pkg.version} (${gitSha})`),
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
