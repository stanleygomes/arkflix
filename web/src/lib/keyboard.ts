/**
 * Abre o teclado do celular já no toque. O Safari do iPhone só mostra o
 * teclado se o foco acontecer dentro do próprio toque, e o campo da busca só
 * existe depois que a janela abre. Então foca um campo provisório agora; quando
 * o campo de verdade pegar o foco, o teclado continua aberto e o provisório some.
 */
export function primeKeyboard(): void {
  if (typeof document === 'undefined') return
  const tmp = document.createElement('input')
  tmp.setAttribute('aria-hidden', 'true')
  tmp.tabIndex = -1
  tmp.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0'
  document.body.appendChild(tmp)
  tmp.focus()
  const drop = () => tmp.remove()
  tmp.addEventListener('blur', drop, { once: true })
  setTimeout(drop, 1500)
}
