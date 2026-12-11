<script lang="ts">
  // Contas online do perfil: Jellyfin (filmes e séries, uma conta por perfil),
  // músicas (Navidrome/Subsonic, uma por perfil) e RomM (um servidor pro app;
  // aqui só escolhe qual perfil sincroniza os saves). A senha vai direto pro
  // login: o app guarda um token (ou, no Subsonic, o par salgado t/s).
  import { api } from '../lib/api'
  import { play } from '../lib/sound'
  import { app, confirm, go, toast } from '../lib/state.svelte'
  import type { Accounts } from '../lib/types'
  import Icon from './Icon.svelte'

  let { profile }: { profile: string } = $props()

  let acc = $state<Accounts | null>(null)
  let host = $state('')
  let user = $state('')
  let pass = $state('')
  let jError = $state('')
  let mError = $state('')
  let busy = $state(false)
  let mHost = $state('')
  let mUser = $state('')
  let mPass = $state('')

  async function load() {
    try {
      acc = await api.profileAccounts(profile)
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  $effect(() => {
    void profile
    load()
  })

  // o perfil em uso ganha a conta na hora (a aba Filmes e séries já abre)
  async function syncCurrent() {
    if (profile === app.profile?.current) {
      app.watch = await api.watchStatus()
      app.music = await api.musicStatus()
      app.musicServer = null
    }
  }

  async function linkMusic(e?: Event) {
    e?.preventDefault()
    if (!mHost.trim() || !mUser.trim() || !mPass) {
      mError = 'Preencha endereço, usuário e senha'
      return
    }
    busy = true
    mError = ''
    try {
      await api.connectMusic(profile, mHost.trim(), mUser.trim(), mPass)
      mPass = ''
      play('accept')
      await load()
      await syncCurrent()
      toast(`Músicas conectadas: ${acc?.music.base}`, 'ok')
    } catch (err) {
      mError = (err as Error).message
      play('error')
    } finally {
      busy = false
    }
  }

  async function unlinkMusic() {
    const ok = await confirm('Desconectar as músicas deste perfil? As playlists e favoritas continuam no servidor; o que foi baixado fica no PC.', 'Desconectar', true)
    if (!ok) return
    try {
      await api.disconnectMusic(profile)
      await load()
      await syncCurrent()
      toast('Músicas desconectadas', 'ok')
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  async function link(e?: Event) {
    e?.preventDefault()
    if (!host.trim() || !user.trim() || !pass) {
      jError = 'Preencha endereço, usuário e senha'
      return
    }
    busy = true
    jError = ''
    try {
      await api.connectWatch(profile, host.trim(), user.trim(), pass)
      pass = ''
      play('accept')
      await load()
      await syncCurrent()
      toast(`Jellyfin vinculado: ${acc?.jellyfin.server || acc?.jellyfin.base}`, 'ok')
    } catch (err) {
      jError = (err as Error).message
      play('error')
    } finally {
      busy = false
    }
  }

  async function unlink() {
    const ok = await confirm('Desvincular o Jellyfin deste perfil? Filmes e séries somem daqui; o histórico continua no servidor.', 'Desvincular', true)
    if (!ok) return
    try {
      await api.disconnectWatch(profile)
      await load()
      await syncCurrent()
      toast('Jellyfin desvinculado', 'ok')
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  async function takeRomM() {
    try {
      acc = await api.linkRomM(profile)
      play('accept')
      toast('Os saves do servidor agora sincronizam neste perfil', 'ok')
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }
</script>

<fieldset class="accounts">
  <legend>Contas vinculadas</legend>
  {#if acc}
    <div class="account">
      <h3><Icon name="film" /> Jellyfin <span class="meta muted">filmes e séries</span></h3>
      {#if acc.jellyfin.connected}
        <p class="status">
          Conectado a <strong>{acc.jellyfin.server || acc.jellyfin.base}</strong> como <strong>{acc.jellyfin.user}</strong>.
        </p>
        <p class="muted">O que este perfil assistiu, a lista e o controle dos pais vêm dessa conta.</p>
        <div class="row">
          <button class="btn danger" data-nav onclick={unlink}>Desvincular</button>
        </div>
      {:else}
        <p class="muted">Cada perfil usa a própria conta. Pro perfil infantil, use uma conta com controle dos pais no Jellyfin.</p>
        <form class="form" onsubmit={link} aria-label="Vincular o Jellyfin">
          <label class="field">
            <span class="field-label">Endereço</span>
            <input type="text" data-nav bind:value={host} placeholder="https://servidor.exemplo.com/cinema" autocomplete="url" spellcheck="false" />
          </label>
          <label class="field">
            <span class="field-label">Usuário</span>
            <input type="text" data-nav bind:value={user} placeholder="Usuário" autocomplete="username" spellcheck="false" />
          </label>
          <label class="field">
            <span class="field-label">Senha</span>
            <input type="password" data-nav bind:value={pass} placeholder="Senha" autocomplete="current-password" />
          </label>
          {#if jError}<p class="error" role="alert">{jError}</p>{/if}
          <div class="row">
            <button type="submit" class="btn primary" data-nav disabled={busy}><Icon name="film" /> Vincular</button>
          </div>
        </form>
      {/if}
    </div>

    <div class="account" data-account="music">
      <h3><Icon name="music" /> Music <span class="meta muted">Navidrome/Subsonic</span></h3>
      {#if acc.music.connected}
        <p class="status">
          Conectado a <strong>{acc.music.base}</strong> como <strong>{acc.music.user}</strong>{acc.music.server ? ` (${acc.music.server})` : ''}.
        </p>
        <p class="muted">Playlists, favoritas e o que este perfil ouviu vêm dessa conta. O app guarda só um token derivado da senha.</p>
        <div class="row">
          <button class="btn danger" data-nav onclick={unlinkMusic}>Desconectar músicas</button>
        </div>
      {:else}
        <p class="muted">Navidrome ou outro servidor Subsonic (o arkflix-server também serve). Cada perfil usa a própria conta; o infantil só ouve.</p>
        <form class="form" onsubmit={linkMusic} aria-label="Conectar as músicas">
          <label class="field">
            <span class="field-label">Servidor de músicas</span>
            <input type="text" data-nav bind:value={mHost} placeholder="https://servidor.exemplo.com/music" autocomplete="url" spellcheck="false" />
          </label>
          <label class="field">
            <span class="field-label">Conta de músicas</span>
            <input type="text" data-nav bind:value={mUser} placeholder="Usuário" autocomplete="username" spellcheck="false" />
          </label>
          <label class="field">
            <span class="field-label">Senha das músicas</span>
            <input type="password" data-nav bind:value={mPass} placeholder="Senha" autocomplete="current-password" />
          </label>
          {#if mError}<p class="error" role="alert">{mError}</p>{/if}
          <div class="row">
            <button type="submit" class="btn primary" data-nav disabled={busy}><Icon name="music" /> Conectar músicas</button>
          </div>
        </form>
      {/if}
    </div>

    <div class="account">
      <h3><Icon name="cloud" /> Servidor <span class="meta muted">jogos e saves</span></h3>
      {#if !acc.romm.connected}
        <p class="muted">Nenhum servidor ligado no app.</p>
        <div class="row">
          <button class="btn" data-nav onclick={() => go({ name: 'settings', tab: 'server' })}><Icon name="cloud" /> Ligar o servidor</button>
        </div>
      {:else if acc.romm.mine}
        <p class="status">Os saves deste perfil sincronizam com <strong>{acc.romm.user}</strong> em {acc.romm.base}.</p>
      {:else}
        <p class="muted">Os saves sincronizam no perfil {acc.romm.owner || 'que ligou o servidor'}. Aqui os jogos baixam, mas os saves ficam neste PC.</p>
        <div class="row">
          <button class="btn" data-nav onclick={takeRomM}><Icon name="save" /> Sincronizar saves neste perfil</button>
        </div>
      {/if}
    </div>
  {/if}
</fieldset>

<style>
  .form {
    display: grid;
    gap: 0.9rem;
  }
  .error {
    color: var(--danger);
    font-weight: 700;
  }
  /* grupo: sem caixa, régua de 3px em cima; cada conta é um cartão sóbrio */
  .accounts {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    margin: 0;
    padding: 1rem 0 0;
    border: none;
    border-top: var(--edge) solid var(--outline);
  }
  legend {
    float: left;
    width: 100%;
    font-family: var(--font-label);
    font-size: 0.9rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .account {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: var(--edge) solid var(--outline);
    border-radius: var(--radii-sm);
    box-shadow: var(--hard);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 1.05rem;
  }
  h3 .meta {
    font-size: 0.85rem;
  }
  /* campo: rótulo em Bevan em cima, valor numa caixa de texto */
  .field {
    display: grid;
    gap: 0.35rem;
    width: min(100%, 24rem);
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
  .row {
    display: flex;
    gap: 0.8rem;
    flex-wrap: wrap;
  }
</style>
