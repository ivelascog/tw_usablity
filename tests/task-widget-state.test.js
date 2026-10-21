import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const source = await readFile(new URL('../public/tasks/task-widget-state.js', import.meta.url), 'utf8')

test('continuation filters revive dates and retain query modes without including the pending TimeBox', () => {
    const window = {}
    runInNewContext(source, { window, Date })
    const state = { brushGroups: [{ name: 'Pattern', brushes: [
        { coordinates: [['2023-03-01T00:00:00.000Z', 20], ['2023-05-01T00:00:00.000Z', 10]], mode: 'contains', aggregation: 'or' },
        { coordinates: null }
    ] }] }
    const original = JSON.stringify(state)
    const [group] = window.taskWidgetFilters(state)
    assert.equal(group.name, 'Pattern')
    assert.equal(group.brushes.length, 1)
    assert.equal(group.brushes[0].selectionDomain[0][0] instanceof Date, true)
    assert.equal(group.brushes[0].selectionDomain[0][0].toISOString(), '2023-03-01T00:00:00.000Z')
    assert.equal(group.brushes[0].selectionDomain[0][1], 20)
    assert.equal(group.brushes[0].selectionDomain[1][1], 10)
    assert.equal(group.brushes[0].mode, 'contains')
    assert.equal(group.brushes[0].aggregation, 'or')
    assert.equal(JSON.stringify(state), original)
})
