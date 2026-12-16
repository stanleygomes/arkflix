import { describe, expect, it } from 'vitest'
import { missing, type EmulatorsInfo } from './PcPage'

const info: EmulatorsInfo = {
  platform: 'linux',
  canInstall: true,
  emulators: [
    { id: 'retroarch', name: 'RetroArch', installed: true, path: 'org.libretro.RetroArch', version: '1.21' },
    { id: 'pcsx2', name: 'PCSX2', installed: false, path: '', version: '' },
  ],
  cores: [
    { id: 'snes9x', systems: ['snes'], installed: true },
    { id: 'mesen', systems: ['nes'], installed: false },
  ],
  coresDir: '/cores',
  busy: false,
}

describe('emuladores', () => {
  it('lista o que falta', () => {
    expect(missing(info)).toEqual({ emulators: ['PCSX2'], cores: ['mesen'] })
    expect(missing({ ...info, emulators: [], cores: [] })).toEqual({ emulators: [], cores: [] })
  })
})
