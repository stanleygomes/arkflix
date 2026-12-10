// Último release do arkflix no GitHub: a home destaca o instalador do sistema de quem visita.

export const REPO = import.meta.env.VITE_ARKFLIX_REPO || 'stanleygomes/arkflix'

export type Platform = 'linux' | 'windows' | 'macos' | 'other'

export interface ReleaseAsset {
  name: string
  url: string
  size: number
}

export interface Release {
  tag: string
  url: string
  assets: ReleaseAsset[]
}

interface ApiRelease {
  tag_name?: string
  html_url?: string
  assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>
}

export function detectPlatform(userAgent: string): Platform {
  if (/Windows/i.test(userAgent)) return 'windows'
  if (/Android|iPhone|iPad|iPod/i.test(userAgent)) return 'other'
  if (/Macintosh|Mac OS X/i.test(userAgent)) return 'macos'
  if (/Linux|X11|CrOS/i.test(userAgent)) return 'linux'
  return 'other'
}

/** Instalador de cada sistema (os arquivos .sha256 e os nomes antigos ficam de fora). */
export function installerFor(platform: Platform, assets: ReleaseAsset[]): ReleaseAsset | undefined {
  const rank: Record<Platform, RegExp[]> = {
    linux: [/linux.*\.tar\.gz$/],
    windows: [/windows.*setup\.exe$/, /windows.*\.zip$/],
    macos: [/macos.*\.dmg$/],
    other: [],
  }
  const own = assets.filter((a) => !a.name.endsWith('.sha256') && !a.name.startsWith('arkflix-games'))
  for (const re of rank[platform]) {
    const hit = own.find((a) => re.test(a.name))
    if (hit) return hit
  }
  return undefined
}

export function parseRelease(data: unknown): Release | null {
  const r = data as ApiRelease | null
  if (!r || typeof r.tag_name !== 'string') return null
  const assets = (r.assets ?? [])
    .filter((a): a is { name: string; browser_download_url: string; size?: number } => !!a.name && !!a.browser_download_url)
    .map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size ?? 0 }))
  return { tag: r.tag_name, url: r.html_url || `https://github.com/${REPO}/releases/latest`, assets }
}

export async function fetchLatestRelease(signal?: AbortSignal): Promise<Release | null> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  })
  if (!res.ok) return null
  return parseRelease(await res.json())
}

export const PLATFORM_LABEL: Record<Platform, string> = {
  linux: 'Linux',
  windows: 'Windows',
  macos: 'macOS',
  other: 'outros sistemas',
}
