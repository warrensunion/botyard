import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { chatServer } from './src/ai/chat/server.ts'
import { compileServer } from './src/chips/compile/server.ts'

/** The folder that has the installed packages. A git worktree inside this repo borrows the main checkout's. */
function packageHome(from: string): string {
  return existsSync(join(from, 'node_modules', '@mujoco')) || dirname(from) === from ? from : packageHome(dirname(from))
}

export default defineConfig({
  plugins: [react(), compileServer(), chatServer()],
  server: { port: Number(process.env.PORT) || 5173, fs: { allow: ['.', join(packageHome(import.meta.dirname), 'node_modules')] } },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@mujoco/mujoco', 'occt-wasm', '@salusoft89/planegcs', 'manifold-3d'], include: ['avr8js', 'zod'] },
  build: { target: 'es2022' },
  test: { include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000 },
})
