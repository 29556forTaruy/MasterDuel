import { useSignal } from '@preact/signals'
import { useCallback, useEffect } from 'preact/hooks'
import { cardDataMissing, useCardCatalog } from '../../cards/db'
import { parseDeckTypes } from '../../data/deckTypes'
import { newId } from '../../domain/ids'
import { DEFAULT_RANK_RULES, initialState, normalize as normalizeRank, RANK_ORDER, ruleOf } from '../../domain/rank'
import { parseScoreJson } from '../../domain/score'
import { formatTime } from '../../domain/season'
import {
  type DeckType,
  MODE_LABEL,
  type MyDeck,
  type RankName,
  type RankRules,
  SCORE_LABEL,
  type Turn,
} from '../../domain/types'
import { readJson } from '../../store/local'
import { isPlainObject } from '../../store/patch'
import { ImportDpWarning, ImportScoreError } from '../../store/repo'
import {
  allDeckTypes,
  deckTypes,
  isArtifact,
  notify,
  oppName,
  rankRules,
  repo,
  saveFile,
  small,
  storageProtection,
} from '../app'
import { backupReminder, type ExportCheckpoint, isIosSafariTab } from '../backup'
import { AiEntry } from '../components/AiEntry'
import { DeckListEditor } from '../components/DeckListEditor'
import { Confirm, Dialog } from '../components/Dialog'

const today = (): string => new Date().toISOString().slice(0, 10)

function Decks() {
  const catalog = useCardCatalog()
  const editing = useSignal<MyDeck | null>(null)
  const name = useSignal('')
  const renaming = useSignal<MyDeck | null>(null)
  const newName = useSignal('')
  const profile = repo.profile.value
  const add = () => {
    const value = name.value.trim()
    if (!value) return
    const id = newId('d')
    repo.saveDeck({ id, name: value, createdAt: Date.now() })
    if (!profile.activeDeck) repo.patchProfile({ activeDeck: id })
    name.value = ''
  }
  return (
    <section class="card">
      <h2 class="card-title">自分のデッキ</h2>
      <ul class="list">
        {repo.decks.value.map((deck) => (
          <li key={deck.id} class={deck.archived ? 'dim' : ''}>
            <span class="list-main">
              {deck.name}
              {profile.activeDeck === deck.id && <span class="badge">使用中</span>}
              {deck.archived && <span class="badge">しまった</span>}
            </span>
            {catalog && (
              <button
                type="button"
                class="btn btn-small"
                onClick={() => {
                  editing.value = deck
                }}
              >
                デッキリスト
              </button>
            )}
            {!deck.archived && profile.activeDeck !== deck.id && (
              <button type="button" class="btn btn-small" onClick={() => repo.patchProfile({ activeDeck: deck.id })}>
                使う
              </button>
            )}
            <button
              type="button"
              class="btn btn-small"
              onClick={() => {
                renaming.value = deck
                newName.value = deck.name
              }}
            >
              名前
            </button>
            <button
              type="button"
              class="btn btn-small"
              onClick={() => {
                repo.saveDeck({ ...deck, archived: !deck.archived })
                if (!deck.archived && profile.activeDeck === deck.id) repo.patchProfile({ activeDeck: null })
              }}
            >
              {deck.archived ? '戻す' : 'しまう'}
            </button>
          </li>
        ))}
      </ul>
      <form
        class="row"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          class="input grow"
          placeholder="デッキ名（例: 天盃龍 12 月型）"
          aria-label="新しいデッキの名前"
          value={name.value}
          onInput={(e) => {
            name.value = e.currentTarget.value
          }}
        />
        <button type="submit" class="btn btn-primary">
          追加
        </button>
      </form>
      <p class="hint">構築を大きく変えた時は、新しいデッキとして追加すると成績を分けて比べられます。</p>
      {catalog && editing.value && (
        <DeckListEditor
          deck={editing.value}
          catalog={catalog}
          close={() => {
            editing.value = null
          }}
        />
      )}
      {renaming.value && (
        <Dialog
          title="デッキ名の変更"
          onClose={() => {
            renaming.value = null
          }}
        >
          <input
            class="input"
            aria-label="デッキ名"
            value={newName.value}
            onInput={(e) => {
              newName.value = e.currentTarget.value
            }}
          />
          <div class="dialog-actions">
            <span class="spacer" />
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => {
                const deck = renaming.value
                if (deck && newName.value.trim()) repo.saveDeck({ ...deck, name: newName.value.trim() })
                renaming.value = null
              }}
            >
              保存
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}

function RankSection() {
  const rules = rankRules.value
  const rank = repo.rank.value
  const base = rank ?? initialState('gold', 5, rules)
  const rule = ruleOf(rules, base.rank)
  const set = (changes: Partial<typeof base>) => {
    const next = { ...base, ...changes }
    if (changes.rank) {
      const r = ruleOf(rules, changes.rank)
      next.tier = r.tiers
      next.left = r.wins
    }
    if (changes.tier && !changes.left) next.left = ruleOf(rules, next.rank).wins
    repo.setRank(normalizeRank({ ...next, lossRun: 0 }, rules))
  }
  const setRule = (name: RankName, wins: number) => {
    const next: RankRules = {
      ...rules,
      asOf: today(),
      ranks: rules.ranks.map((r) => (r.rank === name ? { ...r, wins: Math.min(9, Math.max(1, wins)) } : r)),
    }
    repo.patchProfile({ rankRules: next })
  }
  const numbers = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
  return (
    <section class="card">
      <h2 class="card-title">ランク</h2>
      <p class="hint">
        ランク戦を記録すると自動で進みます。ゲームの表示とずれた時は、ここで合わせてください。
        {!rank && '（まだ設定されていません。下で選ぶと設定されます）'}
      </p>
      <div class="row row-wrap">
        <label class="field grow">
          <span class="field-label">ランク</span>
          <select
            class="input"
            value={rank ? base.rank : ''}
            onChange={(e) => set({ rank: e.currentTarget.value as RankName })}
          >
            {!rank && <option value="">未設定</option>}
            {RANK_ORDER.map((name) => (
              <option key={name} value={name}>
                {ruleOf(rules, name).label}
              </option>
            ))}
          </select>
        </label>
        <label class="field grow">
          <span class="field-label">Tier</span>
          <select
            class="input"
            value={base.tier}
            disabled={!rank}
            onChange={(e) => set({ tier: Number(e.currentTarget.value) })}
          >
            {numbers(rule.tiers).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label class="field grow">
          <span class="field-label">昇格まであと</span>
          <select
            class="input"
            value={base.left}
            disabled={!rank}
            onChange={(e) => set({ left: Number(e.currentTarget.value) })}
          >
            {numbers(rule.wins).map((n) => (
              <option key={n} value={n}>
                {n} 勝
              </option>
            ))}
          </select>
        </label>
      </div>
      <details>
        <summary>ランクのルールを直す（{rules.asOf} 時点の情報）</summary>
        <p class="hint">
          昇格に必要な勝ち越し数です。攻略情報どうしで食い違いがあるため、ゲーム内の表示と違っていたら直してください。プラチナ以上は「あと最大」の状態で{' '}
          {rules.demoteAfterLosses} 連敗すると 1 Tier 降格する想定です。
        </p>
        <div class="row row-wrap">
          {rules.ranks.map((r) => (
            <label class="field" key={r.rank}>
              <span class="field-label">{r.label}</span>
              <select class="input" value={r.wins} onChange={(e) => setRule(r.rank, Number(e.currentTarget.value))}>
                {numbers(6).map((n) => (
                  <option key={n} value={n}>
                    {n} 勝
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <button
          type="button"
          class="btn btn-small"
          onClick={() => repo.patchProfile({ rankRules: DEFAULT_RANK_RULES })}
        >
          初期値に戻す
        </button>
      </details>
    </section>
  )
}

function Input() {
  const headsTurn = repo.profile.value.headsTurn
  return (
    <section class="card">
      <h2 class="card-title">入力の既定値</h2>
      <label class="field">
        <span class="field-label">コインが表（選択権あり）の時に選ぶ順番</span>
        <select
          class="input"
          value={headsTurn}
          onChange={(e) => repo.patchProfile({ headsTurn: e.currentTarget.value as Turn })}
        >
          <option value="first">先攻</option>
          <option value="second">後攻（後攻を選ぶデッキ向け）</option>
        </select>
      </label>
    </section>
  )
}

function DeckTypeEditor({ deck, close }: { deck: DeckType; close: () => void }) {
  const name = useSignal(deck.name)
  const aliases = useSignal((deck.aliases ?? []).join('\n'))
  return (
    <Dialog title="相手デッキの編集" onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const value = name.value.trim()
          if (!value) return
          repo.saveDeckType(deck.id, {
            name: value,
            aliases: aliases.value
              .split(/\r?\n/)
              .map((alias) => alias.trim())
              .filter(Boolean),
          })
          close()
        }}
      >
        <label class="field">
          <span class="field-label">デッキ名</span>
          <input
            class="input"
            required
            value={name.value}
            onInput={(e) => {
              name.value = e.currentTarget.value
            }}
          />
        </label>
        <label class="field">
          <span class="field-label">別名（1 行に 1 つ）</span>
          <textarea
            class="input"
            rows={3}
            value={aliases.value}
            onInput={(e) => {
              aliases.value = e.currentTarget.value
            }}
          />
        </label>
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={close}>
            やめる
          </button>
          <button type="submit" class="btn btn-primary" disabled={!name.value.trim()}>
            保存
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function DeckTypes() {
  const name = useSignal('')
  const kana = useSignal('')
  const lines = useSignal('')
  const editing = useSignal<DeckType | null>(null)
  const overrides = repo.deckTypes.value
  const hidden = Object.entries(overrides).filter(([, o]) => o.hidden)
  const add = () => {
    const value = name.value.trim()
    if (!value) return
    repo.saveDeckType(newId('t'), { name: value, kana: kana.value.trim(), custom: true })
    name.value = ''
    kana.value = ''
  }
  return (
    <section class="card">
      <h2 class="card-title">相手デッキの一覧</h2>
      <p class="hint">
        {deckTypes.value.length}{' '}
        種類を登録しています。記録画面ではよく当たる順に並びます。一覧にないデッキはここで追加できます。
      </p>
      <form
        class="row row-wrap"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          class="input grow"
          placeholder="デッキ名"
          aria-label="追加する相手デッキの名前"
          value={name.value}
          onInput={(e) => {
            name.value = e.currentTarget.value
          }}
        />
        <input
          class="input grow"
          placeholder="読み（ひらがな、任意）"
          aria-label="読み"
          value={kana.value}
          onInput={(e) => {
            kana.value = e.currentTarget.value
          }}
        />
        <button type="submit" class="btn btn-primary">
          追加
        </button>
      </form>
      <details>
        <summary>まとめて追加</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const { added, skipped } = parseDeckTypes(lines.value, allDeckTypes.value)
            for (const deck of added) repo.saveDeckType(newId('t'), { ...deck, custom: true })
            lines.value = ''
            notify({ text: `相手デッキを ${added.length} 件追加しました（${skipped} 件をスキップ）` })
          }}
        >
          <label class="field">
            <span class="field-label">1 行に 1 デッキ。読みと別名は省略できます。</span>
            <textarea
              class="input"
              rows={4}
              aria-label="まとめて追加する相手デッキ"
              placeholder="名前,よみ,別名1 別名2"
              value={lines.value}
              onInput={(e) => {
                lines.value = e.currentTarget.value
              }}
            />
          </label>
          <button type="submit" class="btn" disabled={!lines.value.trim()}>
            一覧に追加
          </button>
        </form>
      </details>
      <details>
        <summary>名前・別名を編集／一覧から隠す・戻す</summary>
        <ul class="list list-scroll">
          {deckTypes.value.map((d) => (
            <li key={d.id}>
              <span class="list-main">{d.name}</span>
              <button
                type="button"
                class="btn btn-small"
                aria-label={`${d.name}を編集`}
                onClick={() => {
                  editing.value = d
                }}
              >
                編集
              </button>
              <button type="button" class="btn btn-small" onClick={() => repo.saveDeckType(d.id, { hidden: true })}>
                隠す
              </button>
            </li>
          ))}
        </ul>
        {hidden.length > 0 && (
          <>
            <p class="field-label">隠したデッキ</p>
            <ul class="list">
              {hidden.map(([id]) => (
                <li key={id}>
                  <span class="list-main">{oppName(id)}</span>
                  <button type="button" class="btn btn-small" onClick={() => repo.saveDeckType(id, { hidden: false })}>
                    戻す
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
      {editing.value && (
        <DeckTypeEditor
          key={editing.value.id}
          deck={editing.value}
          close={() => {
            editing.value = null
          }}
        />
      )}
    </section>
  )
}

function csv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const text = v === null || v === undefined ? '' : String(v)
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
}

const EXPORT_KEY = 'mdn:last-export'
const INSTALL_HINT_KEY = 'mdn:install-hint-dismissed'

function InstallHint() {
  const dismissed = useSignal(small.get(INSTALL_HINT_KEY) === '1')
  if (dismissed.value || !isIosSafariTab(navigator)) return null
  return (
    <aside class="card">
      <p>ホーム画面に追加すると、記録が消えにくくなります（共有ボタン → ホーム画面に追加）。</p>
      <button
        type="button"
        class="link"
        onClick={() => {
          small.set(INSTALL_HINT_KEY, '1')
          dismissed.value = true
        }}
      >
        案内を閉じる
      </button>
    </aside>
  )
}

function Backup() {
  const busy = useSignal(false)
  const pasteOpen = useSignal(false)
  const pasted = useSignal('')
  const pendingImport = useSignal<unknown>(null)
  const correction = useSignal<{ raw: Record<string, unknown>; issue: ImportScoreError; value: string } | null>(null)
  const review = useSignal<{ raw: unknown; warning: string } | null>(null)

  const closeCorrection = useCallback(() => {
    correction.value = null
  }, [correction])
  const previous = useSignal(readJson<ExportCheckpoint>(small, EXPORT_KEY))
  const state = repo.sync.value.state
  const disabled = busy.value || state === 'connecting' || state === 'loading'
  const seasons = Object.keys(repo.profile.value.seasons ?? {})
    .sort()
    .join(',')
  const historyError = useSignal(false)
  useEffect(() => {
    if (state !== 'ok') return
    let active = true
    historyError.value = false
    void repo.loadAllSeasons().catch(() => {
      if (active) historyError.value = true
    })
    return () => {
      active = false
    }
  }, [state, seasons, historyError])
  const reminder = backupReminder(repo.matches.value.length, previous.value)
  const rememberExport = (file: { exportedAt: number; matches: unknown[] }) => {
    previous.value = { at: file.exportedAt, count: file.matches.length }
    small.set(EXPORT_KEY, JSON.stringify(previous.value))
  }
  const reportExportError = (e: unknown) => {
    notify({
      text:
        e instanceof Error && e.name === 'AbortError'
          ? '共有を取り消しました'
          : '保存できませんでした。もう一度お試しください',
    })
  }
  const exportJson = async () => {
    busy.value = true
    try {
      const file = await repo.exportData()
      const ok = await saveFile(`md-senseki-${today()}.json`, JSON.stringify(file))
      if (ok) rememberExport(file)
      notify({
        text: ok
          ? `書き出しました（対戦 ${file.matches.length} 件、削除情報 ${file.deletedMatches?.length ?? 0} 件）`
          : '保存できませんでした。もう一度お試しください',
      })
    } catch (e) {
      reportExportError(e)
    } finally {
      busy.value = false
    }
  }
  const exportCsv = async () => {
    busy.value = true
    try {
      const file = await repo.exportData()
      const decks = new Map(file.decks.map((d) => [d.id, d.name]))
      const rows: (string | number | null | undefined)[][] = [
        [
          '日時',
          'シーズン',
          'モード',
          '使用デッキ',
          'コイン',
          '順番',
          '相手デッキ',
          '結果',
          'レート・DP',
          'タグ',
          'メモ',
          '反省',
        ],
        ...file.matches.map((m) => [
          formatTime(m.ts),
          m.season,
          MODE_LABEL[m.mode],
          m.deck ? (decks.get(m.deck) ?? '') : '',
          m.coin === 'heads' ? '表' : m.coin === 'tails' ? '裏' : '',
          m.turn === 'first' ? '先攻' : m.turn === 'second' ? '後攻' : '',
          oppName(m.opp),
          m.result === 'win' ? '勝ち' : m.result === 'loss' ? '負け' : '引き分け',
          m.score,
          (m.tags ?? []).join(' '),
          m.note,
          m.lesson,
        ]),
      ]
      const ok = await saveFile(`md-senseki-${today()}.csv`, csv(rows))
      if (ok) rememberExport(file)
      notify({ text: ok ? 'CSV を書き出しました' : '保存できませんでした。もう一度お試しください' })
    } catch (e) {
      reportExportError(e)
    } finally {
      busy.value = false
    }
  }
  const runImport = async (raw: unknown, accepted?: string) => {
    busy.value = true
    try {
      const count = await repo.importData(raw, accepted)
      notify({
        text: `読み込みました（対戦 ${count.matches} 件、削除情報 ${count.deletedMatches} 件、デッキ ${count.decks} 件、対面メモ ${count.notes} 件）`,
      })
    } catch (e) {
      if (e instanceof ImportScoreError && isPlainObject(raw)) {
        const value = typeof e.raw === 'string' || typeof e.raw === 'number' ? String(e.raw) : JSON.stringify(e.raw)
        correction.value = { raw, issue: e, value }
      } else if (e instanceof ImportDpWarning) {
        review.value = { raw, warning: e.message }
      } else notify({ text: e instanceof Error ? e.message : '読み込めませんでした' })
    } finally {
      busy.value = false
    }
  }
  const fix = correction.value
  const retry = () => {
    if (!fix || !Array.isArray(fix.raw.matches)) return
    const matches = [...fix.raw.matches]
    matches[fix.issue.index] = { ...matches[fix.issue.index], score: fix.value.trim() || null }
    correction.value = null
    void runImport({ ...fix.raw, matches })
  }
  const prepare = (text: string) => {
    try {
      pendingImport.value = parseScoreJson(text)
    } catch {
      notify({ text: 'ファイルの形式が正しくありません' })
    }
  }

  return (
    <section class="card">
      <h2 class="card-title">書き出しと読み込み</h2>
      {reminder && <p class="banner banner-warn">{reminder}</p>}
      {historyError.value && <p class="hint">過去シーズンの一部を読み込めませんでした。</p>}
      <p class="hint">
        {isArtifact()
          ? '記録は Claude のアーティファクトに保存され、同じアカウントの端末で共有されます。アーティファクトを削除すると記録も消えるため、ときどき書き出しておくと安心です。'
          : '記録はこの端末のブラウザに保存されます。ブラウザのデータを消すと記録も消えるため、ときどき書き出しておいてください。'}
      </p>
      <div class="row row-wrap">
        <button type="button" class="btn" disabled={disabled} onClick={exportJson}>
          すべて書き出す（JSON）
        </button>
        <button type="button" class="btn" disabled={disabled} onClick={exportCsv}>
          対戦を表計算用に書き出す（CSV）
        </button>
      </div>
      <div class="row row-wrap">
        <label class="btn">
          ファイルから読み込む
          <input
            type="file"
            accept=".json,application/json"
            disabled={disabled}
            class="visually-hidden"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (file) prepare(await file.text())
            }}
          />
        </label>
        <button
          type="button"
          class="btn"
          disabled={disabled}
          onClick={() => {
            pasteOpen.value = true
          }}
        >
          貼り付けて読み込む
        </button>
      </div>
      <p class="hint">
        JSON には削除情報も含まれます。別の端末に移すときは、両方のアプリを更新してください。
        ファイルに記載のない対戦はそのまま残ります。
      </p>
      {pasteOpen.value && (
        <Dialog
          title="貼り付けて読み込む"
          onClose={() => {
            pasteOpen.value = false
          }}
        >
          <textarea
            class="input"
            rows={6}
            aria-label="書き出しファイルの中身"
            placeholder="書き出した JSON の中身を貼り付けてください"
            value={pasted.value}
            onInput={(e) => {
              pasted.value = e.currentTarget.value
            }}
          />
          <div class="dialog-actions">
            <span class="spacer" />
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => {
                pasteOpen.value = false
                prepare(pasted.value)
                pasted.value = ''
              }}
            >
              読み込む
            </button>
          </div>
        </Dialog>
      )}
      {fix && (
        <Dialog title="読み込むスコアの修正" onClose={closeCorrection}>
          <p role="alert" class="banner banner-bad">
            {fix.issue.message}
          </p>
          <p>
            まだ読み込んでいません。正しい値を入力するか、空欄にするとその対戦のスコアを未入力にできます。元のファイルは変わりません。
          </p>
          <label class="field">
            <span class="field-label">対戦後の{SCORE_LABEL[fix.issue.mode] ?? 'スコア'}</span>
            <input
              class="input"
              value={fix.value}
              inputMode={fix.issue.mode === 'dc2' ? 'numeric' : 'decimal'}
              onInput={(e) => {
                correction.value = { ...fix, value: e.currentTarget.value }
              }}
            />
          </label>
          <div class="row row-wrap">
            <button
              type="button"
              class="btn"
              onClick={() => {
                correction.value = null
              }}
            >
              やめる
            </button>
            <button type="button" class="btn btn-primary" onClick={retry}>
              修正して読み込む
            </button>
          </div>
        </Dialog>
      )}
      {review.value && (
        <Confirm
          title="DPを確認してください"
          body={review.value.warning}
          okLabel="このまま読み込む"
          onOk={() => {
            const pending = review.value
            if (pending) void runImport(pending.raw, pending.warning)
          }}
          onClose={() => {
            review.value = null
          }}
        />
      )}
      {pendingImport.value !== null && (
        <Confirm
          title="読み込みの確認"
          body="同じ対戦は削除や取り消しも含めて、新しい方を残します。更新時刻が同じときは削除を優先します。読み込みますか。"
          okLabel="読み込む"
          onOk={() => void runImport(pendingImport.value)}
          onClose={() => {
            pendingImport.value = null
          }}
        />
      )}
    </section>
  )
}

const KIND_LABEL = {
  claude: 'Claude のデータベース（端末間で共有）',
  idb: 'この端末のブラウザ（IndexedDB）',
  memory: '一時保存（ページを閉じると消えます）',
  none: '未接続',
} as const
const STATE_LABEL = {
  connecting: '接続しています',
  loading: '読み込んでいます',
  ok: '正常',
  slow: '応答待ち（表示は古い可能性があります）',
  nostore: '保存先に接続できません',
  error: '接続が切れました',
} as const

function Diagnostics() {
  const sync = repo.sync.value
  const result = useSignal<string | null>(null)
  const running = useSignal(false)
  return (
    <section class="card">
      <h2 class="card-title">接続診断</h2>
      <dl class="kv kv-wide">
        <div>
          <dt>保存先</dt>
          <dd>{KIND_LABEL[sync.kind]}</dd>
        </div>
        {__PWA__ && !isArtifact() && (
          <div>
            <dt>保存の保護</dt>
            <dd>{storageProtection.value === null ? '不明' : storageProtection.value ? '有効' : '無効'}</dd>
          </div>
        )}
        <div>
          <dt>状態</dt>
          <dd>{STATE_LABEL[sync.state]}</dd>
        </div>
        <div>
          <dt>送信待ち</dt>
          <dd>
            {sync.pending} 件{sync.dead > 0 ? `（うち保存できないもの ${sync.dead} 件：${sync.deadReason}）` : ''}
          </dd>
        </div>
        <div>
          <dt>端末への控え</dt>
          <dd>{sync.persisted ? '可' : '不可（送信が済むまでページを閉じないでください）'}</dd>
        </div>
        <div>
          <dt>読み込み済みの対戦</dt>
          <dd>
            {repo.matches.value.length} 戦（{repo.loadedSeasons.value.join('、') || 'なし'}）
          </dd>
        </div>
        <div>
          <dt>版</dt>
          <dd>
            {__APP_VERSION__}（{__APP_COMMIT__}、{__BUILD_TIME__}）
          </dd>
        </div>
      </dl>
      <div class="row row-wrap">
        <button
          type="button"
          class="btn"
          disabled={running.value}
          onClick={async () => {
            running.value = true
            result.value = null
            const r = await repo.roundTrip()
            result.value = `${r.ok ? '成功' : '失敗'}：${r.detail}`
            running.value = false
          }}
        >
          書き込みテストを実行
        </button>
        {sync.dead > 0 && (
          <button type="button" class="btn" onClick={() => repo.retryDead()}>
            保存をやり直す
          </button>
        )}
      </div>
      {result.value && (
        <p class="hint" role="status">
          {result.value}
        </p>
      )}
    </section>
  )
}

export function PrefsScreen() {
  return (
    <div class="screen">
      <Decks />
      <RankSection />
      <Input />
      <DeckTypes />
      <AiEntry kind="image" />
      {__PWA__ && !isArtifact() && <InstallHint />}
      <Backup />
      <Diagnostics />
      <section class="card">
        <h2 class="card-title">このツールについて</h2>
        <p class="hint">カード名・読み・種別の出典は DawnbrandBots の yaml-yugi です。</p>
        {cardDataMissing.value && <p class="hint">カード機能は使えません（カードデータを読み込めませんでした）。</p>}
        <p class="hint">
          MD戦績ノートは個人が作った非公式のツールで、KONAMI
          とは関係ありません。ゲームの画面や通信には一切触れず、手で入力した内容だけを記録します。
        </p>
      </section>
    </div>
  )
}
