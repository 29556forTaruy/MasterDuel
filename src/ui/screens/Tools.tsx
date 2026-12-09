import { useSignal } from '@preact/signals'
import { HandCalculator } from './HandCalculator'
import { LadderCalculator } from './LadderCalculator'

export function ToolsScreen() {
  const tool = useSignal<'hand' | 'ladder'>('hand')
  const openedLadder = useSignal(false)
  return (
    <div class="screen">
      <div class="seg" role="group" aria-label="数理ツール">
        <button
          type="button"
          class="seg-item"
          aria-pressed={tool.value === 'hand'}
          onClick={() => {
            tool.value = 'hand'
          }}
        >
          初手確率
        </button>
        <button
          type="button"
          class="seg-item"
          aria-pressed={tool.value === 'ladder'}
          onClick={() => {
            openedLadder.value = true
            tool.value = 'ladder'
          }}
        >
          到達見通し
        </button>
      </div>
      <div hidden={tool.value !== 'hand'}>
        <HandCalculator />
      </div>
      {openedLadder.value && (
        <div hidden={tool.value !== 'ladder'}>
          <LadderCalculator />
        </div>
      )}
    </div>
  )
}
