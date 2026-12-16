import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, LoaderCircle, Monitor } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { desktopCall, useDesktopEvents, type LocalGame } from '../lib/desktop'
import type { Rom } from './api'
import { toast } from './ui'

interface Task {
  id: string
  state: string
  progress: number
  message?: string
}

const pct = (p: number) => `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`

/**
 * Dentro do app desktop: joga no emulador do PC ou baixa o jogo antes.
 * Sem o jogo no núcleo (o app ainda não ligou a conta), cai no `fallback`.
 */
export function DesktopPlay({ rom, fallback }: { rom: Rom; fallback: ReactNode }) {
  const qc = useQueryClient()
  const key = ['desktop', 'game', rom.id]
  const q = useQuery({
    queryKey: key,
    queryFn: () => desktopCall<LocalGame>('LocalGame', rom.id, rom.platform_fs_slug || rom.platform_slug, rom.fs_name).catch(() => null),
  })
  const g = q.data
  const [busy, setBusy] = useState(false)
  const [task, setTask] = useState<Task | null>(null)

  useDesktopEvents(true, (name, data) => {
    if (name === 'library') void qc.invalidateQueries({ queryKey: key })
    const t = data as Task
    if (name === 'task' && g && t?.id === `download:${g.id}`) {
      setTask(t)
      if (t.state === 'error') toast(t.message || 'O download falhou.', true)
    }
  })

  if (q.isPending) {
    return (
      <span className="am-btn am-btn--ink opacity-60" aria-busy="true">
        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Jogar no PC
      </span>
    )
  }
  if (!g) return <>{fallback}</>

  async function run(method: 'Play' | 'DownloadGame', ...args: unknown[]) {
    setBusy(true)
    try {
      await desktopCall(method, ...args)
      if (method === 'Play') toast('Abrindo no emulador do PC.')
      else toast('Na fila de downloads.')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'O app não respondeu.', true)
    } finally {
      setBusy(false)
    }
  }

  if (!g.remote) {
    return (
      <button type="button" className="am-btn am-btn--ink" disabled={busy} onClick={() => void run('Play', g.id, '')}>
        <Monitor className="h-4 w-4" aria-hidden="true" /> Jogar no PC
      </button>
    )
  }
  const downloading = task && ['queued', 'running', 'waiting', 'paused'].includes(task.state)
  if (downloading) {
    const label = task.state === 'running' ? `Baixando ${pct(task.progress)}` : task.state === 'paused' ? 'Download pausado' : 'Na fila'
    return (
      <span className="am-btn am-btn--ink opacity-80" role="status">
        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> {label}
      </span>
    )
  }
  return (
    <button type="button" className="am-btn am-btn--ink" disabled={busy} onClick={() => void run('DownloadGame', g.id)}>
      <Download className="h-4 w-4" aria-hidden="true" /> Baixar pro PC
    </button>
  )
}
