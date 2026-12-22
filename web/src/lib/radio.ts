/**
 * Grupo de rádios no padrão ARIA (notas em estrelas, corações): uma parada só
 * no Tab e as setas trocam a escolha. Só a lógica, sem DOM, pra dar pra testar.
 */

/** Qual opção fica no Tab: a marcada; sem nenhuma marcada, a primeira. */
export function radioTabStop(checked: number, count: number): number {
  return checked >= 0 && checked < count ? checked : 0
}

/**
 * Próxima opção pra tecla (setas dão a volta, Home e End vão às pontas), ou
 * null se a tecla não é do grupo.
 */
export function radioKey(key: string, index: number, count: number): number | null {
  if (count <= 0) return null
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}
