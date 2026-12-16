// Compila o binário Go uma vez (modo web, sem janela) e confere o build do web.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { APP_DIR, BIN, DIST } from './paths'

export default function setup() {
  if (!existsSync(`${DIST}/index.html`)) throw new Error('web não compilado pra raiz: rode make desktop-web')
  execFileSync('go', ['build', '-o', BIN, '.'], { cwd: APP_DIR, stdio: 'inherit' })
}
