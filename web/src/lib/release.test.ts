import { describe, expect, it } from 'vitest'
import { detectPlatform, installerFor, parseRelease } from './release'

const api = {
  tag_name: 'v3.3.0',
  html_url: 'https://github.com/o/r/releases/tag/v3.3.0',
  assets: [
    { name: 'arkflix-v3.3.0-linux-x86_64.tar.gz', browser_download_url: 'https://x/l.tgz', size: 10 },
    { name: 'arkflix-v3.3.0-linux-x86_64.tar.gz.sha256', browser_download_url: 'https://x/l.sha', size: 1 },
    { name: 'arkflix-games-linux-x86_64.tar.gz', browser_download_url: 'https://x/old.tgz', size: 10 },
    { name: 'arkflix-v3.3.0-windows-x86_64-setup.exe', browser_download_url: 'https://x/w.exe', size: 20 },
    { name: 'arkflix-v3.3.0-windows-x86_64.zip', browser_download_url: 'https://x/w.zip', size: 20 },
    { name: 'arkflix-v3.3.0-macos-universal.dmg', browser_download_url: 'https://x/m.dmg', size: 30 },
  ],
}

describe('release', () => {
  it('lê a resposta do GitHub', () => {
    const r = parseRelease(api)
    expect(r?.tag).toBe('v3.3.0')
    expect(r?.assets).toHaveLength(6)
    expect(parseRelease(null)).toBeNull()
    expect(parseRelease({ message: 'Not Found' })).toBeNull()
  })

  it('detecta o sistema pelo user agent', () => {
    expect(detectPlatform('Mozilla/5.0 (X11; Linux x86_64) Firefox/130')).toBe('linux')
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macos')
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 14) Chrome/120')).toBe('other')
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('other')
  })

  it('escolhe o instalador certo, sem checksum nem nome antigo', () => {
    const assets = parseRelease(api)!.assets
    expect(installerFor('linux', assets)?.url).toBe('https://x/l.tgz')
    expect(installerFor('windows', assets)?.url).toBe('https://x/w.exe')
    expect(installerFor('macos', assets)?.url).toBe('https://x/m.dmg')
    expect(installerFor('other', assets)).toBeUndefined()
    expect(installerFor('macos', [])).toBeUndefined()
  })
})
