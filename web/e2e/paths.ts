import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(here, '../..')
export const APP_DIR = resolve(ROOT, 'desktop')
/** Build do web pra raiz (make desktop-web), o mesmo que a janela embute. */
export const DIST = resolve(ROOT, 'build', 'webui')
export const BIN = resolve(ROOT, 'build', 'e2e', 'arkflix')
