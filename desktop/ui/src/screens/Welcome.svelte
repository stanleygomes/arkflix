<script lang="ts">
  // Primeira vez do app: entrar em Games (RomM), Cinema (Jellyfin) ou Music
  // (Subsonic). Cada um vale contra o arkflix-server (prefixos /games, /cinema,
  // /music) ou um servidor legado. Depois vem a configuração do perfil. A senha
  // só vai pro login (o app guarda um token); o resto liga depois.
  import { tick } from 'svelte'
  import Icon from '../components/Icon.svelte'
  import WindowControls from '../components/WindowControls.svelte'
  import { api } from '../lib/api'
  import { pushHandler } from '../lib/input'
  import { focusDefault } from '../lib/nav'
  import { play } from '../lib/sound'
  import { app, prompt, resetTo } from '../lib/state.svelte'

  type Kind = 'games' | 'cinema' | 'music'
  const KINDS: Record<Kind, { label: string; server: string; hint: string; host: string; icon: 'pad' | 'film' | 'music' }> = {
    games: { label: 'Games', server: 'RomM', hint: 'Jogos e saves na nuvem, com o login do seu servidor.', host: 'https://servidor.exemplo.com/games', icon: 'pad' },
    cinema: { label: 'Cinema', server: 'Jellyfin', hint: 'Filmes e séries, com o login do seu servidor.', host: 'https://servidor.exemplo.com/cinema', icon: 'film' },
    music: { label: 'Music', server: 'Subsonic', hint: 'Músicas, com o login do seu servidor.', host: 'https://servidor.exemplo.com/music', icon: 'music' },
  }
  let kind = $state<Kind>('games')
  const k = $derived(KINDS[kind])

  let host = $state('')
  let user = $state('')
  let pass = $state('')
  let error = $state('')
  let busy = $state(false)

  $effect(() => {
    tick().then(focusDefault)
  })

  // aqui não tem "voltar": só entrar
  $effect(() =>
    pushHandler((a) => {
      if (app.prompt) return false
      return a === 'back' || a === 'menu' || a === 'search' || a === 'random' || a === 'fav' || a === 'details' || a === 'prevTab' || a === 'nextTab'
    }),
  )

  async function ask(title: string, value: string, secret = false): Promise<string | null> {
    let got: string | null = null
    await prompt(title, value, 'OK', async (v) => {
      got = secret ? v : v.trim()
      return null
    }, { max: secret ? 200 : 120, secret })
    tick().then(focusDefault)
    return got
  }

  function next(suggest = '') {
    resetTo({ name: 'profile', id: 'main', setup: true, suggest })
  }

  async function login() {
    if (!host || !user || !pass) {
      error = 'Preencha endereço, usuário e senha'
      play('error')
      return
    }
    busy = true
    error = ''
    try {
      let who: string
      if (kind === 'games') {
        who = (await api.connectRemote(host, user, pass)).user
      } else if (kind === 'music') {
        app.music = await api.connectMusic('main', host, user, pass)
        who = app.music.user
      } else {
        app.watch = await api.connectWatch('main', host, user, pass)
        who = app.watch.user
      }
      pass = ''
      play('accept')
      const name = who.charAt(0).toUpperCase() + who.slice(1)
      next(name)
    } catch (err) {
      error = (err as Error).message
      play('error')
    } finally {
      busy = false
    }
  }
</script>

<div class="welcome">
  <!-- sem a moldura do sistema: a barra de arrastar e os botões da janela são nossos -->
  <div class="winbar"><WindowControls /></div>
  <main class="card" aria-labelledby="welcome-title">
    <p class="logo">Arkflix</p>
    <h1 id="welcome-title">Entre na sua conta</h1>
    <p class="lead">{k.hint}</p>

    <div class="kinds" role="radiogroup" aria-label="Entrar em">
      {#each Object.entries(KINDS) as [id, info] (id)}
        <button
          type="button"
          class="kind"
          role="radio"
          data-nav
          aria-checked={kind === id}
          onclick={() => {
            kind = id as Kind
            error = ''
          }}
        >
          <Icon name={info.icon} /> {info.label}
        </button>
      {/each}
    </div>

    <form
      class="form"
      aria-label={`Entrar em ${k.label}`}
      onsubmit={(e) => {
        e.preventDefault()
        login()
      }}
    >
      <button type="button" class="field" data-nav data-nav-default onclick={async () => (host = (await ask('Endereço do servidor', host)) ?? host)}>
        <span class="field-label">Servidor</span>
        <span class="value" class:empty={!host}>{host || k.host}</span>
      </button>
      <button type="button" class="field" data-nav onclick={async () => (user = (await ask('Usuário', user)) ?? user)}>
        <span class="field-label">Usuário</span>
        <span class="value" class:empty={!user}>{user || 'Usuário'}</span>
      </button>
      <button type="button" class="field" data-nav onclick={async () => (pass = (await ask('Senha', '', true)) ?? pass)}>
        <span class="field-label">Senha</span>
        <span class="value" class:empty={!pass}>{pass ? '•'.repeat(Math.min(pass.length, 12)) : 'Senha'}</span>
      </button>
      {#if error}<p class="error" role="alert"><span class="bang" aria-hidden="true">!</span>{error}</p>{/if}
      <button type="submit" class="btn primary wide" data-nav disabled={busy}>
        {busy ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
    <p class="muted small">Direto do seu servidor pra sua tela, sem escalas.</p>
  </main>
</div>

<style>
  .winbar {
    position: fixed;
    inset: 0 0 auto 0;
    display: flex;
    justify-content: flex-end;
    padding: 0.6rem 0.8rem;
    --wails-draggable: drag;
  }
  .welcome {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    overflow-y: auto;
    padding: 1.5rem 1rem;
  }
  /* simples e minimalista, como o login do web */
  .card {
    position: relative;
    width: min(32rem, calc(100vw - 2rem));
    display: grid;
    gap: 1rem;
    padding: 1.75rem 2rem 1.5rem;
    text-align: center;
  }
  .logo {
    font-family: var(--font-label);
    font-size: 0.85rem;
    letter-spacing: 0.3em;
    text-transform: uppercase;
    color: var(--muted);
  }
  h1 {
    font-family: var(--font-body);
    font-weight: 700;
    letter-spacing: -0.01em;
    font-size: clamp(1.9rem, 5vw, 2.4rem);
  }
  /* o anel de foco fica só no campo (o botão inteiro não ganha contorno) */
  .field[data-nav]:focus-visible {
    outline: none;
  }
  .field:focus-visible .value {
    border-color: var(--focus);
    box-shadow: 0 0 0 3px var(--focus);
  }
  .lead {
    color: var(--muted);
  }

  /* grupo de alternância numa peça só: o escolhido fica verde-azulado */
  .kinds {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    background: var(--surface);
    border: var(--edge) solid var(--outline);
    border-radius: var(--radii-sm);
    box-shadow: var(--hard-sm);
  }
  .kind {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    font-family: var(--font-label);
    font-size: 0.85rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    min-height: 3.6rem;
    padding: 0.6rem;
    font: inherit;
    color: var(--text);
    background: none;
    border: none;
    border-radius: 0;
    cursor: pointer;
    transition: background var(--t) var(--ease);
  }
  .kind:not(:last-child) {
    border-inline-end: var(--edge) solid var(--outline);
  }
  .kind:first-child {
    border-start-start-radius: 6px;
    border-end-start-radius: 6px;
  }
  .kind:last-child {
    border-start-end-radius: 6px;
    border-end-end-radius: 6px;
  }
  .kind:hover {
    background: color-mix(in srgb, var(--outline) 12%, var(--surface));
  }
  .kind[aria-checked='true'] {
    background: var(--accent-2);
    color: var(--bg);
    box-shadow: inset 3px 3px 0 color-mix(in srgb, var(--outline) 45%, transparent);
  }
  .kind[data-nav]:focus-visible {
    outline-offset: -7px;
  }
  .kind[aria-checked='true'][data-nav]:focus-visible {
    outline-color: var(--bg);
  }

  .form {
    display: grid;
    gap: 0.9rem;
  }
  /* campo: rótulo em Bevan em cima, valor numa caixa de texto */
  .field {
    display: grid;
    gap: 0.35rem;
    padding: 0;
    font: inherit;
    color: var(--text);
    text-align: start;
    background: none;
    border: none;
    cursor: text;
  }
  .field-label {
    font-family: var(--font-label);
    font-size: 0.78rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .value {
    display: block;
    min-height: 2.9rem;
    padding: 0.6rem 0.75rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    background: var(--balloon);
    border: var(--edge) solid var(--outline);
    border-radius: var(--radii-sm);
    box-shadow: var(--hard-sm);
    transition:
      border-color var(--t) var(--ease),
      box-shadow var(--t) var(--ease);
  }
  .field:hover .value {
    border-color: var(--focus);
    box-shadow: 4px 4px 0 var(--focus);
  }
  .value.empty {
    color: var(--muted);
    font-style: italic;
  }
  .wide {
    width: 100%;
    justify-content: center;
  }
  .error {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    color: var(--danger);
  }
  .bang {
    flex: none;
    display: grid;
    place-items: center;
    width: 1.1rem;
    height: 1.1rem;
    font-family: var(--font-label);
    font-size: 0.75rem;
    color: var(--bg);
    background: var(--danger);
  }
  .small {
    font-size: 0.85rem;
    text-align: center;
  }
</style>
