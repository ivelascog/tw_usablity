import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const source = await readFile(new URL('../public/tasks/task-page.js', import.meta.url), 'utf8')
const weatherSource = await readFile(new URL('../public/study-weather.js', import.meta.url), 'utf8')
const stateSource = await readFile(new URL('../public/tasks/task-widget-state.js', import.meta.url), 'utf8')
const widgetStateHelpers = {}
runInNewContext(stateSource, { window: widgetStateHelpers, Date })

async function mountTask(taskNumber, part, storage, wallTime = 1000000) {
    let now = 0
    let wall = wallTime
    let binding
    let renderCount = 0
    let renderedFilters
    let failSave = false
    const posts = []
    const listeners = new Map()
    const nodes = new Map()
    const element = () => ({
        value: '', hidden: false, disabled: false, textContent: '',
        addEventListener(type, handler) { this[type] = handler },
        querySelector: () => null,
        querySelectorAll: () => [],
        setCustomValidity() {}, reportValidity: () => true,
        replaceChildren() {}, setAttribute() {}, focus() {}
    })
    for (const id of ['description', 'finish-task', 'start-task', 'task-workspace', 'time-widget', 'task-response-form', 'submit-answer', 'task-feedback']) nodes.set(id, element())
    const answer = element()
    if (taskNumber === 9) answer.tagName = 'SELECT'
    const intro = element()
    const form = nodes.get('task-response-form')
    form.querySelectorAll = () => [answer]
    form.querySelector = () => intro
    const feedback = nodes.get('task-feedback')
    feedback.querySelector = () => element()
    feedback.hidden = true
    nodes.get('task-workspace').hidden = true
    nodes.get('start-task').disabled = true
    const guide = { open: false }
    const location = { search: '', assign(url) { this.next = url }, replace(url) { this.next = url } }
    class TaskDate extends Date { static now() { return wall } }
    const row = { DATE: new TaskDate(Date.UTC(2023, 0, 1)), TG: 15, STAID: 1, StationGroup: 'Coastal Stations' }
    runInNewContext(`${weatherSource}\n${source}`, {
        window: { studyDebugMode: true, location, addEventListener(type, handler) { listeners.set(type, handler) } },
        navigator: { userAgent: '' },
        document: {
            currentScript: { dataset: { taskNumber: String(taskNumber), taskPart: String(part) } },
            getElementById: id => nodes.get(id),
            querySelector: () => guide
        },
        sessionStorage: {
            getItem: key => storage.get(key) ?? null,
            setItem: (key, value) => storage.set(key, value),
            removeItem: key => storage.delete(key)
        },
        Date: TaskDate, Map, URLSearchParams,
        performance: { now: () => now },
        FormData: class { get() { return null } },
        console: { error() {} },
        d3: {
            csv: async () => [row], max: (rows, get) => get(rows[0]), groups: rows => [[1, rows]],
            utcMonth: { count: () => 0, offset: date => date, floor: date => date, range: () => [] },
            utcFormat: () => () => '',
            scaleOrdinal: () => ({ domain() { return this }, range() { return this } })
        },
        TimeWidget(data, { target, filters }) {
            renderCount++
            renderedFilters = filters
            target.value = []
            target.brushGroups = new Map()
            target.extent = { x: [row.DATE, row.DATE], y: [0, 40] }
            return target
        },
        taskWidgetFilters: widgetStateHelpers.taskWidgetFilters,
        restoreTaskWidgetState() {}, trackTimeWidgetInteractions() {},
        bindTaskCompletion(config) { binding = config },
        async fetch(path, options) {
            if (options?.method === 'POST') {
                posts.push(JSON.parse(options.body))
                return { ok: !failSave, status: failSave ? 500 : 204 }
            }
            const body = path === '/study-config' ? { debugMode: true } : { answer: null }
            return { ok: true, json: async () => body }
        }
    })
    await new Promise(resolve => setImmediate(resolve))
    return {
        nodes, answer, posts, location,
        filters: () => JSON.parse(JSON.stringify(renderedFilters ?? [])),
        elapsed: () => binding.elapsedMs(), renders: () => renderCount, wall: () => wall,
        advance(ms) { now += ms; wall += ms },
        start: () => nodes.get('start-task').click(),
        submit: () => form.submit({ preventDefault() {}, stopImmediatePropagation() {} }),
        leave: () => listeners.get('pagehide')(),
        failSave(value) { failSave = value }
    }
}

for (const taskNumber of [7, 8, 9]) test(`task ${taskNumber} excludes the gap and part-2 reading time, retaining active time on reload and retries`, async () => {
    const answers = taskNumber === 9 ? ['Interior Stations', 'Coastal Stations'] : [12, 8]
    const otherPattern = {
        groupId: 0, name: 'Participant pattern', isActive: true, isEnabled: true,
        brushes: [{
            timeBoxId: 0, coordinates: [['2023-01-01T00:00:00.000Z', 40], ['2023-02-01T00:00:00.000Z', 30]],
            mode: 'contains', aggregation: 'or'
        }]
    }
    const storage = new Map()
    const first = await mountTask(taskNumber, 1, storage)
    first.advance(30000)
    first.start()
    assert.deepEqual(first.filters(), [])
    first.nodes.get('time-widget').brushGroups.set(0, {
        name: otherPattern.name, isActive: true, isEnable: true, brushes: new Map([[0, {
            ...otherPattern.brushes[0], selectionDomain: otherPattern.brushes[0].coordinates
        }]])
    })
    first.advance(5000)
    first.answer.value = String(answers[0])
    await first.submit()
    assert.match(first.location.next, /-part-2\.html$/)
    assert.equal(first.elapsed(), 5000)

    const second = await mountTask(taskNumber, 2, storage, first.wall() + 100000)
    assert.equal(second.nodes.get('start-task').textContent, 'Start part 2')
    assert.equal(second.nodes.get('start-task').disabled, false)
    assert.equal(second.nodes.get('task-workspace').hidden, true)
    assert.equal(second.renders(), 0)
    second.advance(60000)
    assert.equal(second.elapsed(), 5000)
    second.leave()

    const afterReading = await mountTask(taskNumber, 2, storage, second.wall() + 10000)
    assert.equal(afterReading.nodes.get('task-workspace').hidden, true)
    assert.equal(afterReading.elapsed(), 5000)
    afterReading.start()
    assert.equal(afterReading.nodes.get('start-task').hidden, true)
    assert.equal(afterReading.nodes.get('task-workspace').hidden, false)
    const expectedCoordinates = taskNumber === 7
        ? [[['2023-03-01', 20], ['2023-06-01', 10]], [['2023-06-01', 40], ['2023-09-01', 30]]]
        : [[['2023-01-01', 20], ['2023-04-01', 0]], [['2023-06-01', 40], ['2023-09-01', 20]]]
    const [group] = afterReading.filters()
    assert.equal(afterReading.filters().length, 1)
    assert.equal(group.isActive, true)
    assert.equal(group.isEnable, true)
    if (taskNumber === 9) {
        assert.equal(group.name, otherPattern.name)
        assert.deepEqual(group.brushes, [{
            selectionDomain: otherPattern.brushes[0].coordinates, mode: 'contains', aggregation: 'or'
        }])
    } else {
        assert.deepEqual(group.brushes, expectedCoordinates.map(coordinates => ({
            selectionDomain: coordinates.map(([date, temperature]) => [`${date}T00:00:00.000Z`, temperature]),
            mode: 'intersect', aggregation: 'and'
        })))
    }
    afterReading.advance(7000)
    afterReading.answer.value = String(answers[1])
    assert.equal(afterReading.elapsed(), 12000)
    const changedGroup = { name: 'Edited in part B', isActive: true, isEnable: true, brushes: new Map() }
    afterReading.nodes.get('time-widget').brushGroups.set(0, changedGroup)
    afterReading.leave()

    const resumed = await mountTask(taskNumber, 2, storage, afterReading.wall() + 500)
    assert.equal(resumed.nodes.get('task-workspace').hidden, false)
    assert.equal(resumed.answer.value, String(answers[1]))
    assert.equal(resumed.filters()[0].name, changedGroup.name)
    assert.equal(resumed.elapsed(), 12500)
    resumed.advance(2000)
    resumed.failSave(true)
    await resumed.submit()
    assert.equal(resumed.posts[0].completionSeconds, 15)
    assert.deepEqual(resumed.posts[0].answers, answers)
    resumed.advance(30000)
    assert.equal(resumed.elapsed(), 14500)
    resumed.failSave(false)
    await resumed.submit()
    assert.equal(resumed.posts[1].completionSeconds, 15)
    assert.equal(resumed.nodes.get('task-feedback').hidden, false)
})
