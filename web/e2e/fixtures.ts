// Fixture "app": um binário do desktop por teste, numa pasta isolada, com o
// RomM falso em /fake-romm (stanley / senha123).
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BIN, DIST } from './paths'

export interface App {
  url: string
  /** Chamadas que os emuladores falsos receberam. */
  calls: () => string
}

export const test = base.extend<{ app: App; romSlowMs: number }>({
  /** Pausa (ms) entre pedaços dos downloads do RomM falso: dá tempo de ver o progresso. */
  romSlowMs: [0, { option: true }],
  app: async ({ romSlowMs }, use, info) => {
    const root = info.outputPath('fx')
    const proc = spawn(BIN, ['--web', '127.0.0.1:0', '--fixture', root, '--test', '--assets', DIST], {
      env: { ...process.env, ARKFLIX_FAKE_SLEEP: '0.3', ...(romSlowMs ? { ARKFLIX_FAKE_ROMM_SLOW: String(romSlowMs) } : {}) },
    })
    let log = ''
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`servidor não subiu: ${log}`)), 10_000)
      proc.stdout.on('data', (d: Buffer) => {
        log += String(d)
        const m = /em (http:\/\/\S+)/.exec(log)
        if (m) {
          clearTimeout(timer)
          resolve(m[1])
        }
      })
      proc.stderr.on('data', (d: Buffer) => (log += String(d)))
      proc.on('exit', (code: number | null) => reject(new Error(`servidor saiu (${code}): ${log}`)))
    })
    const calls = () => (existsSync(join(root, 'bin/calls.log')) ? readFileSync(join(root, 'bin/calls.log'), 'utf8') : '')
    await use({ url, calls })
    proc.kill()
  },
})

export { expect }

/** Entra como RomM no RomM falso; o login liga a conta ao app (catálogo no PC). */
export async function signIn(page: Page, app: App) {
  await page.goto(app.url + '/')
  await page.getByRole('radio', { name: 'RomM' }).click()
  await page.getByLabel(/Servidor/).fill(`${app.url}/fake-romm`)
  await page.getByLabel(/Usuário/).fill('stanley')
  await page.getByLabel('Senha', { exact: true }).fill('senha123')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page).toHaveURL(/\/games/)
  // o app baixa o catálogo do servidor em segundo plano
  await expect
    .poll(async () => {
      const r = await page.request.post(`${app.url}/api/call/RemoteStatus`, { headers: { 'X-Arkflix': '1' }, data: [] })
      return ((await r.json()) as { result: { games: number } }).result.games
    })
    .toBeGreaterThan(0)
}

/** Varredura de acessibilidade (axe, WCAG 2.1 A/AA). Zero violações. */
export async function axe(page: Page, label: string) {
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const found = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)
  expect(found, `acessibilidade em ${label}`).toEqual([])
}
