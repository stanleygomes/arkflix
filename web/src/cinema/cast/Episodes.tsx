import { useEffect, useState } from 'react'
import { getEpisodes, getItem, getSeasons, imageUrl, type Item } from '../api'
import { castEpisode } from './sdk'

/** Lista da temporada (com troca de temporada) de quem está na TV; some se não for série. */
export function Episodes({ itemId }: { itemId: string }) {
  const [series, setSeries] = useState('')
  const [seasons, setSeasons] = useState<Item[]>([])
  const [season, setSeason] = useState('')
  const [eps, setEps] = useState<Item[]>([])
  const [busy, setBusy] = useState('')
  useEffect(() => {
    let live = true
    getItem(itemId)
      .then(async (it) => {
        if (!live || it.Type !== 'Episode' || !it.SeriesId || !it.SeasonId) return setSeries('')
        const ss = (await getSeasons(it.SeriesId)).Items
        if (!live) return
        setSeries(it.SeriesId)
        setSeasons(ss)
        setSeason(it.SeasonId)
      })
      .catch(() => setSeries(''))
    return () => {
      live = false
    }
  }, [itemId])
  useEffect(() => {
    if (!series || !season) return
    let live = true
    getEpisodes(series, season)
      .then((p) => live && setEps(p.Items))
      .catch(() => live && setEps([]))
    return () => {
      live = false
    }
  }, [series, season])
  if (!series) return null
  return (
    <section className="cx-eps" aria-label="Episódios">
      <div className="cx-eps__head">
        <h3>Episódios</h3>
        {seasons.length > 1 && (
          <select aria-label="Temporada" value={season} onChange={(e) => setSeason(e.target.value)}>
            {seasons.map((s) => (
              <option key={s.Id} value={s.Id}>
                {s.Name}
              </option>
            ))}
          </select>
        )}
      </div>
      <ul>
        {eps.map((e) => {
          const now = e.Id === itemId
          return (
            <li key={e.Id}>
              <button
                type="button"
                className={now ? 'is-now' : ''}
                aria-current={now ? 'true' : undefined}
                disabled={busy === e.Id}
                onClick={() => {
                  if (now) return
                  setBusy(e.Id)
                  castEpisode(e.Id).catch(() => {}).finally(() => setBusy(''))
                }}
              >
                <img src={imageUrl(e.Id, 'Primary', { width: 160 }) ?? ''} alt="" loading="lazy" />
                <span>
                  <b>
                    {e.IndexNumber ? `${e.IndexNumber}. ` : ''}
                    {e.Name}
                  </b>
                  {now && <small>Na TV agora</small>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
