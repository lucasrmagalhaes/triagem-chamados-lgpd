import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/main.ts', 'src/cli/**', 'src/dataset/frases.ts'],
      reporter: ['text-summary', 'text'],
      // Piso abaixo do medido (cerca de 90% de linhas), para a cobertura nao cair sem alguem notar.
      thresholds: { statements: 85, branches: 75, functions: 85, lines: 85 },
    },
  },
});
