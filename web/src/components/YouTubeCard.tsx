import { useQuery } from '@tanstack/react-query'
import { MonitorPlay } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ago, getStatus, type YouTubeStatus } from '../videos/api'
import { SketchArrow } from './Sketch'

function summary(s: YouTubeStatus | undefined): string {
  if (!s) return 'Canais, vídeos e sincronização.'
  if (!s.connected) return 'Conecte pra ver os vídeos dos seus canais.'
  if (s.error) return 'A última busca falhou. Veja o que houve.'
  if (s.running) return 'Conectada · buscando vídeos novos…'
  return ['Conectada', s.syncedAt && `última busca ${ago(s.syncedAt)}`].filter(Boolean).join(' · ')
}

/** Na página do perfil: a conta do YouTube numa linha, com link pra administrar. */
export function YouTubeCard() {
  const { data } = useQuery({ queryKey: ['youtube', 'status'], queryFn: getStatus, staleTime: 10_000 })
  return (
    <Link to="/videos/conta" className="flex min-h-[68px] items-center gap-4 rounded-[14px] border border-outline bg-card px-4 py-3 text-text no-underline transition-colors hover:border-control">
      <MonitorPlay className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Conta do YouTube</span>
        <span className="block text-sm text-soft">{summary(data)}</span>
      </span>
      <SketchArrow />
    </Link>
  )
}
