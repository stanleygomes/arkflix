import { useRef, type KeyboardEvent } from 'react'
import { radioKey, radioTabStop } from './radio'

/**
 * Props de cada botão `role="radio"` de um grupo: só a opção marcada (ou a
 * primeira) entra no Tab, e setas, Home e End escolhem e levam o foco junto.
 * `checked` é o índice marcado (-1 = nenhum); `select` recebe o índice novo.
 */
export function useRadioGroup(count: number, checked: number, select: (index: number) => void) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const stop = radioTabStop(checked, count)
  return (index: number) => ({
    ref: (el: HTMLButtonElement | null) => {
      refs.current[index] = el
    },
    tabIndex: index === stop ? 0 : -1,
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      const next = radioKey(e.key, index, count)
      if (next === null) return
      e.preventDefault()
      e.stopPropagation()
      select(next)
      refs.current[next]?.focus()
    },
  })
}
