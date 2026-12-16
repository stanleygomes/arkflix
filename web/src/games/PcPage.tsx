import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, LoaderCircle, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { desktopCall, useDesktop, useDesktopEvents } from '../lib/desktop'
import { GamesLayout, PageTitle } from './GamesLayout'
import { Empty, ErrorBox, toast } from './ui'

export interface EmulatorsInfo {
  platform: string
  canInstall: boolean
  reason?: string
  emulators: Array<{ id: string; name: string; installed: boolean; path: string; version: string }>
  cores: Array<{ id: string; systems: string[]; installed: boolean }>
  coresDir: string
  busy: boolean
}

interface Task {
  id: string
  state: string
  progress: number
  message?: string
}

/** O que falta instalar: emuladores pelo nome e os cores do RetroArch. */
export function missing(info: EmulatorsInfo): { emulators: string[]; cores: string[] } {
  return {
    emulators: info.emulators.filter((e) => !e.installed).map((e) => e.name),
    cores: info.cores.filter((c) => !c.installed).map((c) => c.id),
  }
}

const EMULATORS_KEY = ['desktop', 'emulators']

/** Tudo que é deste PC (só aparece dentro do app desktop). */
export function PcPage() {
  const desktop = useDesktop()
  return (
    <GamesLayout title="Este PC">
      <PageTitle kicker="APP DESKTOP" title="Este PC" />
      {desktop ? (
        <EmulatorsSection />
      ) : (
        <Empty title="SÓ NO APP DESKTOP">Abra o Arkflix instalado no PC pra cuidar dos emuladores.</Empty>
      )}
    </GamesLayout>
  )
}

function EmulatorsSection() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: EMULATORS_KEY, queryFn: () => desktopCall<EmulatorsInfo>('EmulatorStatus') })
  const [task, setTask] = useState<Task | null>(null)
  const [asking, setAsking] = useState(false)

  useDesktopEvents(true, (name, data) => {
    if (name === 'emulators') qc.setQueryData(EMULATORS_KEY, { ...(data as EmulatorsInfo), busy: false })
    const t = data as Task
    if (name !== 'task' || t?.id !== 'emulators') return
    setTask(t)
    if (t.state === 'done') toast(t.message || 'Emuladores prontos.')
    if (t.state === 'error') toast(t.message || 'A instalação falhou.', true)
    if (t.state !== 'running') void qc.invalidateQueries({ queryKey: EMULATORS_KEY })
  })

  async function install(which: string[]) {
    setAsking(true)
    try {
      await desktopCall('InstallEmulators', which)
      setTask({ id: 'emulators', state: 'running', progress: 0 })
    } catch (e) {
      toast(e instanceof Error ? e.message : 'O app não respondeu.', true)
    } finally {
      setAsking(false)
    }
  }

  if (q.isError) return <ErrorBox error={q.error} />
  const info = q.data
  if (!info) {
    return <span className="skel-shimmer block h-40 w-full rounded" aria-busy="true" />
  }
  const busy = asking || info.busy || task?.state === 'running'
  const lack = missing(info)
  const nothingMissing = lack.emulators.length === 0 && lack.cores.length === 0
  const blocked = busy || !info.canInstall
  const coresOk = info.cores.length - lack.cores.length

  return (
    <section className="space-y-4" aria-labelledby="pc-emus">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <p className="ag-pixel ag-kicker m-0">EMULADORES</p>
          <h2 id="pc-emus" className="font-display text-[26px] font-medium tracking-tight m-0">
            {nothingMissing ? 'Tudo instalado' : 'Falta instalar'}
          </h2>
        </div>
        <button type="button" className="am-btn am-btn--ink" disabled={blocked || nothingMissing} onClick={() => void install([])}>
          <Download className="h-4 w-4" aria-hidden="true" /> Instalar o que falta
        </button>
      </header>

      {!info.canInstall && info.reason && <p className="m-0 text-[15px] text-soft">{info.reason}</p>}
      {busy && (
        <p className="m-0 flex items-center gap-2 text-[15px] text-text" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Instalando… {task ? `${Math.round(task.progress * 100)}%` : ''}
        </p>
      )}

      <ul className="am-panel list-none !p-2">
        {info.emulators.map((e) => (
          <li key={e.id} className="am-row">
            <span className={`ag-dot ag-dot--${e.installed ? 'finished' : 'failed'}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-text">{e.name}</span>
              <span className="block truncate text-[13px] text-soft">{e.installed ? [e.version, e.path].filter(Boolean).join(' · ') : 'Não instalado'}</span>
            </span>
            <button
              type="button"
              className="am-btn"
              disabled={blocked}
              aria-label={`${e.installed ? 'Atualizar' : 'Instalar'} ${e.name}`}
              onClick={() => void install([e.id])}
            >
              {e.installed ? <RefreshCw className="h-4 w-4" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
              {e.installed ? 'Atualizar' : 'Instalar'}
            </button>
          </li>
        ))}
        <li className="am-row">
          <span className={`ag-dot ag-dot--${lack.cores.length ? 'failed' : 'finished'}`} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] text-text">
              Cores do RetroArch: {coresOk} de {info.cores.length}
            </span>
            <span className="block truncate text-[13px] text-soft">
              {lack.cores.length ? `Faltam: ${lack.cores.join(', ')}` : info.coresDir}
            </span>
          </span>
          <button type="button" className="am-btn" disabled={blocked} aria-label="Atualizar os cores do RetroArch" onClick={() => void install(['cores'])}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Atualizar
          </button>
        </li>
      </ul>
    </section>
  )
}
