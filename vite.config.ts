import { configDefaults } from 'vitest/config'
import { defineConfig } from 'vite'

// `npm run test:browser` sets this and runs only the *.browser.test.ts files (headless Chromium through Playwright, BL-102).
const browser = process.env.BREACHLINE_BROWSER_TESTS === '1'

export default defineConfig({
  // Own port: Minecraft-mini and jet-pilot use Vite's default 5173.
  server: { port: 5180, strictPort: true },
  preview: { port: 5181, strictPort: true },
  test: {
    environment: 'node', // sim/ is pure logic, no DOM needed
    // the agent's pure parts; Playwright is never imported by the default run
    include: browser ? ['src/**/*.browser.test.ts'] : ['src/**/*.test.ts', 'ai-agent/lib/**/*.test.js'],
    exclude: browser ? configDefaults.exclude : [...configDefaults.exclude, '**/*.browser.test.ts'],
  },
})
