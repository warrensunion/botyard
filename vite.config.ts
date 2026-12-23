import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { compileServer } from './src/chips/compile/server.ts'

export default defineConfig({
  plugins: [react(), compileServer()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@mujoco/mujoco'], include: ['avr8js', 'zod'] },
  build: { target: 'es2022' },
  test: { include: ['src/**/*.test.ts', 'tests/**/*.test.ts'], testTimeout: 60_000 },
})
