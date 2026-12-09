import { useSignal } from '@preact/signals'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import { dayKey, formatClock } from '../../domain/season'
import { type Match, type MatchupNote, MODE_LABEL } from '../../domain/types'
import { type MatchupRow, matchupTable } from '../../stats/matchup'
import { decisive, emptyTally, wilsonOf, winRate } from '../../stats/winrate'
import { deckName, deckTypes, oppName, pct, repo, searchDeckTypes } from '../app'
import { CautionField } from '../components/CautionField'
import { RateBar, range, record } from '../components/RateBar'

const NOTE_FIELDS = {
  stop: '止めどころ',
  first: '先攻時の方針',
  second: '後攻時の方針',
  caution: '警戒するカード',
  free: '自由記述',
} satisfies Record<keyof Omit<MatchupNote, 'u'>, string>
type NoteKey = keyof typeof NOTE_FIELDS
type Edits = Partial<Record<NoteKey, string>>
const noteKeys = Object.keys(NOTE_FIELDS) as NoteKey[]
const RESULT = { win: '勝ち', loss: '負け', draw: '引き分け' }

function NoteEditor({ id }: { id: string }) {
  const edits = useSignal<Edits>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stored = repo.notes.value[id]
  const save = useCallback(() => {
    clearTimeout(timer.current)
    const changes = edits.peek()
    if (Object.keys(changes).length) {
      repo.saveNote(id, changes)
      edits.value = {}
    }
  }, [id, edits])

  useLayoutEffect(() => {
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [save])

  const change = (key: NoteKey, value: string) => {
    edits.value = { ...edits.peek(), [key]: value }
    clearTimeout(timer.current)
    timer.current = setTimeout(save, 800)
  }
  return (
    <section class="card">
      <h3 class="card-title">対面メモ</h3>
      {noteKeys.map((key) =>
        key === 'caution' ? (
          <CautionField
            key={key}
            value={edits.value[key] ?? stored?.[key] ?? ''}
            change={(s) => change(key, s)}
            save={save}
          />
        ) : (
          <label class="field" key={key}>
            <span class="field-label">{NOTE_FIELDS[key]}</span>
            <textarea
              class="input"
              rows={2}
              value={edits.value[key] ?? stored?.[key] ?? ''}
              onInput={(e) => {
                change(key, e.currentTarget.value)
              }}
              onBlur={save}
            />
          </label>
        ),
      )}
    </section>
  )
}

function MatchupDetail({ id, row, matches }: { id: string; row?: MatchupRow; matches: Match[] }) {
  const history = useMemo(() => matches.filter((m) => m.opp === id).reverse(), [matches, id])
  const lessons = history.filter((m) => m.lesson?.trim())
  return (
    <div class="screen matchup-detail">
      <section class="card">
        <h2 class="card-title">対 {oppName(id)}</h2>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">順番</th>
                <th scope="col">戦績</th>
                <th scope="col">勝率（95% 区間）</th>
              </tr>
            </thead>
            <tbody>
              {(['all', 'first', 'second'] as const).map((turn) => {
                const tally = row?.[turn] ?? emptyTally()
                const ci = wilsonOf(tally)
                return (
                  <tr key={turn} class={decisive(tally) < 10 ? 'row-thin' : ''}>
                    <th scope="row">{{ all: '通算', first: '先攻', second: '後攻' }[turn]}</th>
                    <td>{record(tally)}</td>
                    <td>
                      <RateBar rate={winRate(tally)} ci={ci} n={decisive(tally)} />
                      {ci && <span class="hint">{range(ci)}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <NoteEditor key={id} id={id} />
      <section class="card">
        <h3 class="card-title">過去の反省</h3>
        {lessons.length ? (
          <ul class="lessons">
            {lessons.map((m) => (
              <li key={m.id}>
                <span class="hint">
                  {dayKey(m.ts)} {formatClock(m.ts)}
                </span>
                <p class="matchup-lesson">{m.lesson}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p class="hint">この対面の反省はまだありません。</p>
        )}
      </section>
      <section class="card">
        <h3 class="card-title">対戦履歴（直近 30 戦）</h3>
        {history.length ? (
          <ul class="recent">
            {history.slice(0, 30).map((m) => (
              <li class="matchup-history" key={m.id}>
                <strong>{RESULT[m.result]}</strong>
                <div class="recent-main">
                  <span>
                    {MODE_LABEL[m.mode]}・{deckName(m.deck)}
                  </span>
                  <span class="recent-sub">
                    {dayKey(m.ts)} {formatClock(m.ts)}　
                    {m.turn === 'first' ? '先攻' : m.turn === 'second' ? '後攻' : '順番未記録'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p class="hint">この対面の記録はまだありません。</p>
        )}
      </section>
    </div>
  )
}

export function MatchupsScreen() {
  const query = useSignal('')
  const selected = useSignal<string | null>(null)
  const error = useSignal(false)
  const matches = repo.matches.value
  const seasons = Object.keys(repo.profile.value.seasons ?? {})
    .sort()
    .join(',')
  const state = repo.sync.value.state
  useEffect(() => {
    let active = true
    error.value = false
    void repo.loadAllSeasons().catch(() => {
      if (active) error.value = true
    })
    return () => {
      active = false
    }
  }, [seasons, state, error])
  const rows = useMemo(() => new Map(matchupTable(matches).rows.map((r) => [r.opp, r])), [matches])
  const list = [...searchDeckTypes(deckTypes.value, query.value)].sort(
    (a, b) => (rows.get(b.id)?.n ?? 0) - (rows.get(a.id)?.n ?? 0),
  )
  const id = selected.value
  return (
    <div class="matchups-layout">
      <section class="card">
        <h2 class="card-title">相手デッキ</h2>
        <input
          class="input"
          type="search"
          aria-label="相手デッキを検索"
          placeholder="検索（かな・略称）"
          value={query.value}
          onInput={(e) => {
            query.value = e.currentTarget.value
          }}
        />
        {error.value && <p class="hint">過去シーズンの一部を読み込めませんでした。</p>}
        {list.length ? (
          <ul class="matchup-list">
            {list.map((d) => {
              const row = rows.get(d.id)
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    class="matchup-pick"
                    aria-pressed={id === d.id}
                    onClick={() => {
                      selected.value = d.id
                    }}
                  >
                    <span>{d.name}</span>
                    <span class={!row || decisive(row.all) < 10 ? 'hint dim' : 'hint'}>
                      {row?.n ?? 0} 戦・{pct(row?.wr ?? null)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p class="hint">該当するデッキはありません。</p>
        )}
      </section>
      {id ? (
        <MatchupDetail id={id} matches={matches} row={rows.get(id)} />
      ) : (
        <section class="card">
          <p class="hint">相手デッキを選ぶと、成績と対面メモを確認できます。</p>
        </section>
      )}
    </div>
  )
}
