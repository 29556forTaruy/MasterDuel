import { useSignal } from '@preact/signals'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { applyResult, rankLabel } from '../../domain/rank'
import { dpWarnings, isDp, parseScore } from '../../domain/score'
import { formatClock, formatTime, seasonKey, seasonLabel } from '../../domain/season'
import { currentSession } from '../../domain/session'
import {
  type Coin,
  type Match,
  MODE_LABEL,
  type Mode,
  type Result,
  SCORE_LABEL,
  SCORE_MODES,
  type Turn,
} from '../../domain/types'
import { applyFilter } from '../../stats/filter'
import { matchupOf } from '../../stats/matchup'
import { type Tally, tallyOf, winRate } from '../../stats/winrate'
import {
  activeDecks,
  clearDraft,
  deckName,
  deckTypesByFrequency,
  draft,
  go,
  MODES,
  notify,
  oppName,
  pct,
  rankRules,
  repo,
  searchDeckTypes,
  setDraft,
  tagDefs,
  toast,
} from '../app'
import { Dialog } from '../components/Dialog'

const COIN_LABEL: Record<Coin, string> = { heads: '表', tails: '裏' }
const TURN_LABEL: Record<Turn, string> = { first: '先攻', second: '後攻' }
const RESULT_LABEL: Record<Result, string> = { win: '勝ち', loss: '負け', draw: '引き分け' }
const RESULT_MARK: Record<Result, string> = { win: '○', loss: '×', draw: '△' }

const record = (t: Tally): string => `${t.w}勝${t.l}敗${t.d ? `${t.d}分` : ''}`
const other = (turn: Turn): Turn => (turn === 'first' ? 'second' : 'first')

function Toggle<T extends string>(props: {
  label: string
  value: T | null
  options: readonly T[]
  names: Record<T, string>
  onPick: (value: T | null) => void
}) {
  return (
    <div class="field">
      <span class="field-label">{props.label}</span>
      <div class="seg" role="group" aria-label={props.label}>
        {props.options.map((option) => (
          <button
            type="button"
            key={option}
            class="seg-item"
            aria-pressed={props.value === option}
            onClick={() => props.onPick(props.value === option ? null : option)}
          >
            {props.names[option]}
          </button>
        ))}
      </div>
    </div>
  )
}

function OppPicker(props: {
  shortcuts?: boolean
  value: string | null | undefined
  onPick: (id: string | null | undefined) => void
}) {
  const query = useSignal('')
  const expanded = useSignal(false)
  const all = deckTypesByFrequency.value
  const searching = query.value.trim() !== ''
  const list = searching ? searchDeckTypes(all, query.value).slice(0, 24) : all.slice(0, expanded.value ? 200 : 9)
  const selected = props.value
  const showSelected = typeof selected === 'string' && !list.some((d) => d.id === selected)
  return (
    <div class="field">
      <span class="field-label">相手デッキ</span>
      <input
        class="input"
        type="search"
        placeholder="検索（かな・略称）"
        aria-label="相手デッキを検索"
        value={query.value}
        onInput={(e) => {
          query.value = e.currentTarget.value
        }}
      />
      <div class={props.shortcuts && !searching ? 'chips frequent-opponents' : 'chips'}>
        {list.map((d, i) => (
          <button
            type="button"
            key={d.id}
            class="chip opponent-option"
            data-opponent-key={props.shortcuts && i < 9 ? i + 1 : undefined}
            aria-pressed={selected === d.id}
            onClick={() => {
              props.onPick(selected === d.id ? undefined : d.id)
              query.value = ''
            }}
          >
            {props.shortcuts && i < 9 && (
              <span class="chip-key" aria-hidden="true">
                {i + 1}
              </span>
            )}
            {d.name}
          </button>
        ))}
        {showSelected && (
          <button type="button" class="chip" aria-pressed="true" onClick={() => props.onPick(undefined)}>
            {oppName(selected)}
          </button>
        )}
        <button
          type="button"
          class="chip chip-quiet"
          aria-pressed={selected === null}
          onClick={() => props.onPick(selected === null ? undefined : null)}
        >
          不明
        </button>
        {!searching && (
          <button
            type="button"
            class="chip chip-quiet expand-opponents"
            onClick={() => {
              expanded.value = !expanded.value
            }}
          >
            {expanded.value ? '閉じる' : 'すべて表示'}
          </button>
        )}
        {searching && list.length === 0 && <span class="hint">見つかりません。設定から相手デッキを追加できます。</span>}
      </div>
    </div>
  )
}

/** 選んだ相手デッキに対する自分の成績と、過去の反省 */
function MatchupPanel(props: { opp: string; deck: string | null; turn: Turn | null }) {
  const mine = repo.matches.value.filter((m) => m.opp === props.opp && (!props.deck || m.deck === props.deck))
  const row = matchupOf(mine, props.opp)
  const note = repo.notes.value[props.opp]
  const reminders = [
    { label: '止めどころ', text: note?.stop },
    { label: props.turn === 'first' ? '先攻時の方針' : '後攻時の方針', text: props.turn && note?.[props.turn] },
    { label: '警戒するカード', text: note?.caution },
  ].filter(({ text }) => text)
  const lessons = mine
    .filter((m) => m.lesson)
    .slice(-3)
    .reverse()
  return (
    <section class="panel" aria-label="対面情報">
      <h3 class="panel-title">対 {oppName(props.opp)}</h3>
      {row ? (
        <dl class="kv">
          <div>
            <dt>通算</dt>
            <dd>
              {record(row.all)}（{pct(row.wr, 0)}）
            </dd>
          </div>
          <div>
            <dt>先攻</dt>
            <dd>
              {record(row.first)}（{pct(winRate(row.first), 0)}）
            </dd>
          </div>
          <div>
            <dt>後攻</dt>
            <dd>
              {record(row.second)}（{pct(winRate(row.second), 0)}）
            </dd>
          </div>
        </dl>
      ) : (
        <p class="hint">この対面の記録はまだありません。</p>
      )}
      {reminders.length > 0 && (
        <dl class="matchup-reminders">
          {reminders.map(({ label, text }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      )}
      {lessons.length > 0 && (
        <ul class="lessons">
          {lessons.map((m) => (
            <li key={m.id}>{m.lesson}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

function TagPicker(props: { result: 'win' | 'loss' | null; value: string[]; onChange: (tags: string[]) => void }) {
  const defs = Object.entries(tagDefs.value).filter(
    ([, def]) => !def.hidden && (props.result === null || def.kind === 'both' || def.kind === props.result),
  )
  return (
    <div class="chips">
      {defs.map(([id, def]) => {
        const on = props.value.includes(id)
        return (
          <button
            type="button"
            key={id}
            class="chip chip-small"
            aria-pressed={on}
            onClick={() => props.onChange(on ? props.value.filter((t) => t !== id) : [...props.value, id])}
          >
            {def.label}
          </button>
        )
      })}
    </div>
  )
}

function ScoreField(props: {
  mode: Mode
  value: string
  error: string
  edit?: boolean
  previous?: number
  onInput: (text: string) => void
}) {
  const id = props.edit ? 'edit-score' : 'new-score'
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (!props.error || !input.current) return
    // 小さい画面でも直前の対戦の通知でエラーが隠れないようにする。
    input.current.focus({ preventScroll: true })
    input.current.closest('.field')?.scrollIntoView({ block: 'center' })
  }, [props.error])
  return (
    <div class="field">
      <label class="field-label" for={id}>
        対戦後の{SCORE_LABEL[props.mode]}
        {props.edit ? '' : '（省略可）'}
      </label>
      <input
        id={id}
        ref={input}
        class="input"
        inputMode={props.mode === 'dc2' ? 'numeric' : 'decimal'}
        placeholder={props.previous !== undefined ? `前回 ${props.previous}` : ''}
        aria-invalid={Boolean(props.error)}
        aria-describedby={props.error ? `${id}-error` : undefined}
        value={props.value}
        onInput={(e) => props.onInput(e.currentTarget.value)}
      />
      {props.error && (
        <p id={`${id}-error`} class="banner banner-bad" role="alert">
          {props.error}
        </p>
      )}
    </div>
  )
}

function DpReview(props: { text: string; edit?: boolean; onClose: () => void; onAccept: () => void }) {
  return (
    <Dialog title="DPを確認してください" onClose={props.onClose}>
      <p>{props.text}</p>
      <p>勝敗と対戦後のDPが正しければ、そのまま続けられます。</p>
      <div class="row row-wrap">
        <button type="button" class="btn" onClick={props.onClose}>
          入力に戻る
        </button>
        <button type="button" class="btn btn-primary" onClick={props.onAccept}>
          {props.edit ? 'このまま保存' : 'このまま記録'}
        </button>
      </div>
    </Dialog>
  )
}

function EditDialog(props: { match: Match; onClose: () => void }) {
  const m = props.match
  const error = useSignal('')
  const review = useSignal('')
  const originalScore = String(m.score ?? '')
  const form = useSignal({
    coin: m.coin,
    turn: m.turn,
    opp: m.opp as string | null | undefined,
    result: m.result,
    score: originalScore,
    tags: m.tags ?? [],
    note: m.note ?? '',
    lesson: m.lesson ?? '',
  })
  const set = (changes: Partial<typeof form.value>) => {
    form.value = { ...form.value, ...changes }
  }
  const f = form.value
  const scoreLabel = SCORE_LABEL[m.mode]
  const save = (accepted?: string) => {
    const current = repo.findMatch(m.id)
    if (!current || current.mode !== m.mode) {
      props.onClose()
      notify({ text: '対戦が削除されたかモードが変わったため、保存を中止しました。' })
      return
    }
    const changed = scoreLabel && f.score !== originalScore
    const parsed = changed ? parseScore(m.mode, f.score) : { ok: true as const, value: current.score }
    if (!parsed.ok) {
      error.value = parsed.error
      return
    }
    if (m.mode === 'dc2' && (changed || f.result !== current.result)) {
      const text = dpWarnings(repo.matches.value, [{ ...current, result: f.result, score: parsed.value }]).join(' ')
      if (text && text !== accepted) {
        review.value = text
        return
      }
    }
    repo.updateMatch(m.id, {
      coin: f.coin,
      turn: f.turn,
      opp: f.opp ?? null,
      result: f.result,
      // スコアを触っていないときは旧版の値や別端末での訂正を保持する。
      ...(changed ? { score: parsed.value } : {}),
      tags: f.tags.length ? f.tags : null,
      note: f.note.trim() || null,
      lesson: f.lesson.trim() || null,
    })
    props.onClose()
  }
  const remove = () => {
    const removed = repo.deleteMatch(m.id)
    props.onClose()
    if (removed)
      notify({ text: '記録を削除しました', action: { label: '元に戻す', run: () => repo.restoreMatch(removed) } })
  }
  if (review.value) {
    return (
      <DpReview
        edit
        text={review.value}
        onClose={() => {
          review.value = ''
        }}
        onAccept={() => save(review.value)}
      />
    )
  }
  return (
    <Dialog title={`${formatTime(m.ts)} の対戦`} onClose={props.onClose}>
      <p class="hint">
        {MODE_LABEL[m.mode]}・{deckName(m.deck)}
      </p>
      <Toggle
        label="結果"
        value={f.result}
        options={['win', 'loss', 'draw'] as const}
        names={RESULT_LABEL}
        onPick={(v) => v && set({ result: v })}
      />
      <Toggle
        label="コイン"
        value={f.coin}
        options={['heads', 'tails'] as const}
        names={COIN_LABEL}
        onPick={(v) => set({ coin: v })}
      />
      <Toggle
        label="順番"
        value={f.turn}
        options={['first', 'second'] as const}
        names={TURN_LABEL}
        onPick={(v) => set({ turn: v })}
      />
      <OppPicker value={f.opp} onPick={(opp) => set({ opp })} />
      {scoreLabel && (
        <ScoreField
          edit
          mode={m.mode}
          value={f.score}
          error={error.value}
          onInput={(score) => {
            error.value = ''
            set({ score })
          }}
        />
      )}
      {scoreLabel && f.score === originalScore && !parseScore(m.mode, m.score).ok && (
        <p class="banner banner-warn">以前の{scoreLabel}が入力規則に合いません。変更しなければ元の値を保持します。</p>
      )}
      <div class="field">
        <span class="field-label">タグ</span>
        <TagPicker result={f.result === 'draw' ? null : f.result} value={f.tags} onChange={(tags) => set({ tags })} />
      </div>
      <label class="field">
        <span class="field-label">メモ</span>
        <textarea class="input" rows={2} value={f.note} onInput={(e) => set({ note: e.currentTarget.value })} />
      </label>
      <label class="field">
        <span class="field-label">反省（次に同じ相手と当たった時に表示）</span>
        <textarea class="input" rows={2} value={f.lesson} onInput={(e) => set({ lesson: e.currentTarget.value })} />
      </label>
      <div class="dialog-actions">
        <button type="button" class="btn btn-danger" onClick={remove}>
          削除
        </button>
        <span class="spacer" />
        <button type="button" class="btn" onClick={props.onClose}>
          やめる
        </button>
        <button type="button" class="btn btn-primary" onClick={() => save()}>
          保存
        </button>
      </div>
    </Dialog>
  )
}

function RecentList(props: { onEdit: (m: Match) => void }) {
  const recent = repo.matches.value.slice(-20).reverse()
  if (recent.length === 0) return <p class="hint">まだ記録がありません。上のボタンから 1 戦目を記録してください。</p>
  return (
    <ul class="recent">
      {recent.map((m) => (
        <li key={m.id}>
          <button type="button" class="recent-row" onClick={() => props.onEdit(m)}>
            <span class={`mark mark-${m.result}`} role="img" aria-label={RESULT_LABEL[m.result]}>
              {RESULT_MARK[m.result]}
            </span>
            <span class="recent-main">
              <span class={m.opp === null ? 'recent-opp needs-fix' : 'recent-opp'}>
                {m.opp === null ? '相手デッキ未入力' : oppName(m.opp)}
              </span>
              <span class="recent-sub">
                {formatClock(m.ts)}・{MODE_LABEL[m.mode]}
                {m.turn ? `・${TURN_LABEL[m.turn]}` : ''}
                {typeof m.score === 'number' ? `・${m.score}` : ''}
              </span>
            </span>
            <span class="recent-edit">編集</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export function LogScreen() {
  const editing = useSignal<Match | null>(null)
  const help = useSignal(false)
  const screen = useRef<HTMLDivElement>(null)
  const showDetails = useSignal(false)
  const error = useSignal('')
  const review = useSignal<{ text: string; ts: number; result: Result } | null>(null)
  const profile = repo.profile.value
  const d = draft.value
  const mode = profile.mode
  const matches = repo.matches.value
  const now = Date.now()
  const rank = repo.rank.value
  const scoreLabel = SCORE_MODES.includes(mode) ? SCORE_LABEL[mode] : undefined
  const scoreText = d.scoreMode === undefined || d.scoreMode === mode ? d.score : ''
  const season = seasonKey(now)
  const previous = scoreLabel
    ? matches.findLast((m) => m.mode === mode && m.season === season && m.ts <= now)?.score
    : undefined
  const lastScore =
    typeof previous === 'number' && (mode === 'dc2' ? isDp(previous) : Number.isFinite(previous)) ? previous : undefined

  const today = tallyOf(applyFilter(matches, { period: 'today', mode: 'all', deck: 'all' }, now))
  const session = tallyOf(currentSession(matches, now))

  const pickCoin = (coin: Coin | null) => {
    const auto = coin === null ? d.turn : coin === 'heads' ? profile.headsTurn : other(profile.headsTurn)
    setDraft({ coin, turn: auto })
  }

  const commit = (result: Result, accepted?: { text: string; ts: number }) => {
    review.value = null
    if (accepted && mode !== 'dc2') {
      notify({ text: 'モードが変わったため、記録を中止しました。' })
      return
    }
    const parsed = parseScore(mode, scoreLabel ? scoreText : null)
    if (!parsed.ok) {
      error.value = parsed.error
      return
    }
    const ts = accepted?.ts ?? Date.now()
    const score = parsed.value
    if (mode === 'dc2' && score !== null) {
      const text = dpWarnings(repo.matches.value, [{ ts, season: seasonKey(ts), mode, result, score }]).join(' ')
      if (text && text !== accepted?.text) {
        review.value = { text, ts, result }
        return
      }
    }
    const before = mode === 'ranked' ? rank : null
    const match = repo.addMatch({
      mode,
      deck: profile.activeDeck,
      coin: d.coin,
      turn: d.turn,
      opp: d.opp ?? null,
      result,
      ts,
      score,
      tags: d.tags.length ? d.tags : null,
      note: d.note.trim() || null,
      lesson: d.lesson.trim() || null,
    })
    error.value = ''
    clearDraft()
    showDetails.value = false
    let text = `${RESULT_LABEL[result]}を記録しました（対 ${oppName(match.opp)}）`
    if (before) {
      const { next, event } = applyResult(before, result, rankRules.value)
      if (event === 'promote') text = `昇格：${rankLabel(next, rankRules.value)}。${text}`
      if (event === 'demote') text = `降格：${rankLabel(next, rankRules.value)}。${text}`
    }
    notify({ text, action: { kind: 'undo-record', label: '取り消す', run: () => repo.deleteMatch(match.id) } })
  }

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return
      if (document.querySelector('[aria-modal="true"]')) return
      const target = document.activeElement
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))
      )
        return

      const key = event.key.toLowerCase()
      if (/^[1-9]$/.test(key)) {
        const chip = screen.current?.querySelector<HTMLButtonElement>(`[data-opponent-key="${key}"]`)
        if (!chip?.getClientRects().length) return
        if (chip.getAttribute('aria-pressed') !== 'true') chip.click()
      } else {
        switch (key) {
          case 'h':
            pickCoin('heads')
            break
          case 't':
            pickCoin('tails')
            break
          case 'f':
            setDraft({ turn: 'first' })
            break
          case 's':
            setDraft({ turn: 'second' })
            break
          case '/':
            screen.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
            break
          case 'w':
            commit('win')
            break
          case 'l':
            commit('loss')
            break
          case 'z': {
            const action = toast.peek()?.action
            if (action?.kind !== 'undo-record') return
            action.run()
            toast.value = null
            break
          }
          case '?':
            help.value = true
            break
          default:
            return
        }
      }
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  return (
    <div class="screen" ref={screen}>
      <section class="card">
        <div class="row">
          <label class="field grow">
            <span class="field-label">モード</span>
            <select
              class="input"
              value={mode}
              onChange={(e) => {
                if (d.score && d.scoreMode === undefined) setDraft({ scoreMode: mode })
                error.value = ''
                repo.patchProfile({ mode: e.currentTarget.value as Mode })
              }}
            >
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label class="field grow">
            <span class="field-label">使用デッキ</span>
            <select
              class="input"
              value={profile.activeDeck ?? ''}
              onChange={(e) => {
                const value = e.currentTarget.value
                if (value === '+') go('prefs')
                else repo.patchProfile({ activeDeck: value || null })
              }}
            >
              <option value="">未設定</option>
              {activeDecks.value.map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.name}
                </option>
              ))}
              <option value="+">＋ デッキを追加…</option>
            </select>
          </label>
        </div>
        <p class="status-line">
          <span>{seasonLabel(season)}</span>
          {mode === 'ranked' &&
            (rank ? (
              <span>
                {rankLabel(rank, rankRules.value)}・あと {rank.left} 勝で昇格
              </span>
            ) : (
              <button type="button" class="link" onClick={() => go('prefs')}>
                現在のランクを設定する
              </button>
            ))}
          {scoreLabel && lastScore !== undefined && (
            <span>
              現在の{scoreLabel} {lastScore}
            </span>
          )}
        </p>
      </section>

      <section class="card">
        <div class="row">
          <Toggle
            label="コイントス"
            value={d.coin}
            options={['heads', 'tails'] as const}
            names={COIN_LABEL}
            onPick={pickCoin}
          />
          <Toggle
            label="順番"
            value={d.turn}
            options={['first', 'second'] as const}
            names={TURN_LABEL}
            onPick={(turn) => setDraft({ turn })}
          />
        </div>
        <OppPicker shortcuts value={d.opp} onPick={(opp) => setDraft({ opp })} />
        {typeof d.opp === 'string' && <MatchupPanel opp={d.opp} deck={profile.activeDeck} turn={d.turn} />}

        {scoreLabel && (
          <ScoreField
            mode={mode}
            value={scoreText}
            previous={lastScore}
            error={error.value}
            onInput={(score) => {
              error.value = ''
              setDraft({ score, scoreMode: mode })
            }}
          />
        )}

        <button
          type="button"
          class="link"
          aria-expanded={showDetails.value}
          onClick={() => {
            showDetails.value = !showDetails.value
          }}
        >
          {showDetails.value ? '詳細を閉じる' : 'タグ・メモ・反省を付ける'}
        </button>
        {showDetails.value && (
          <div class="details">
            <TagPicker result={null} value={d.tags} onChange={(tags) => setDraft({ tags })} />
            <label class="field">
              <span class="field-label">メモ</span>
              <textarea
                class="input"
                rows={2}
                value={d.note}
                onInput={(e) => setDraft({ note: e.currentTarget.value })}
              />
            </label>
            <label class="field">
              <span class="field-label">反省（次に同じ相手と当たった時に表示）</span>
              <textarea
                class="input"
                rows={2}
                value={d.lesson}
                onInput={(e) => setDraft({ lesson: e.currentTarget.value })}
              />
            </label>
          </div>
        )}

        <div class="result-row">
          <button type="button" class="btn btn-result btn-win" onClick={() => commit('win')}>
            勝ち
          </button>
          <button type="button" class="btn btn-result btn-loss" onClick={() => commit('loss')}>
            負け
          </button>
          <button type="button" class="btn btn-draw" onClick={() => commit('draw')}>
            引き分け
          </button>
        </div>
      </section>

      <section class="card">
        <dl class="kv">
          <div>
            <dt>今日</dt>
            <dd>
              {record(today)}（{pct(winRate(today), 0)}）
            </dd>
          </div>
          <div>
            <dt>今のセッション</dt>
            <dd>
              {record(session)}（{pct(winRate(session), 0)}）
            </dd>
          </div>
        </dl>
        <h2 class="card-title">直近の対戦</h2>
        <RecentList
          onEdit={(m) => {
            editing.value = m
          }}
        />
      </section>

      <button
        type="button"
        class="link"
        onClick={() => {
          help.value = true
        }}
      >
        キーボード操作（?）
      </button>
      {help.value && (
        <Dialog
          title="キーボード操作"
          onClose={() => {
            help.value = false
          }}
        >
          <dl class="kv kv-wide">
            {[
              ['H / T', 'コインを表 / 裏にする'],
              ['F / S', '先攻 / 後攻にする'],
              ['1〜9', '表示順で相手デッキを選ぶ'],
              ['/', '相手デッキを検索する'],
              ['W / L', '勝ち / 負けを記録する'],
              ['Z', 'お知らせの表示中に記録を取り消す'],
              ['?', 'この一覧を開く'],
            ].map(([keys, label]) => (
              <div key={keys}>
                <dt>{keys}</dt>
                <dd>{label}</dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            class="btn"
            onClick={() => {
              help.value = false
            }}
          >
            閉じる
          </button>
        </Dialog>
      )}
      {review.value && (
        <DpReview
          text={review.value.text}
          onClose={() => {
            review.value = null
          }}
          onAccept={() => {
            const pending = review.value
            if (pending) commit(pending.result, pending)
          }}
        />
      )}
      {editing.value && (
        <EditDialog
          key={editing.value.id}
          match={editing.value}
          onClose={() => {
            editing.value = null
          }}
        />
      )}
    </div>
  )
}
