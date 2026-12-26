import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { toast } from '../ui'
import { castResume, getCast, isCasting } from './sdk'

let sending = false

async function playOnTv(id: string) {
  if (sending) return // o clique duplo não manda duas vezes
  sending = true
  try {
    toast(`Enviando pra ${getCast().device || 'TV'}…`)
    await castResume(id)
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Não deu pra tocar na TV.', true)
  } finally {
    sending = false
  }
}

/** Link de "tocar". Com o Chromecast ativo, manda pra TV e fica na página; sem ele (ou numa aba nova), abre o player. */
export function PlayLink({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const onClick = (e: MouseEvent) => {
    if (!isCasting() || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    void playOnTv(id)
  }
  return (
    <Link to={`/cinema/assistir/${id}`} className={className} onClick={onClick}>
      {children}
    </Link>
  )
}
