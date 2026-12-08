import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

async function createApp(t, debug = false, decodedJson = false) {
    const checks = new Map([['video', { answer: null, is_correct: null }]])
    const app = Fastify()
    app.decorate('mysql', {
        async execute(sql, values) {
            if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
            if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
            if (sql.includes('SELECT task_number') || sql.includes('FROM study_final_questionnaires')) return [[]]
            if (sql.includes('FROM study_checks')) return [[...checks]
                .filter(([key]) => !sql.includes('check_key IN') || values.slice(1).includes(key))
                .map(([check_key, value]) => ({ check_key, ...value,
                    answer: decodedJson && typeof value.answer === 'string' ? JSON.parse(value.answer) : value.answer }))]
            if (sql.startsWith('INSERT INTO study_checks')) {
                if (!checks.has(values[1])) checks.set(values[1], { answer: values[2], is_correct: values[3] })
                return [{ affectedRows: 1 }]
            }
            throw new Error(`Unexpected query: ${sql}`)
        }
    })
    process.env.STUDY_DEBUG_MODE = String(debug)
    const plugin = debug ? (await import('../src/routes.js?comprehension-debug')).default : routes
    await app.register(plugin)
    process.env.STUDY_DEBUG_MODE = 'false'
    t.after(() => app.close())
    const request = (key, payload) => app.inject({
        method: payload ? 'POST' : 'GET', url: `/study-checks/${key}`,
        headers: { cookie: 'study_participant_id=participant' }, payload
    })
    return { app, checks, request }
}

for (const [secondAnswer, expectedCorrect] of [['all-stations', false], ['touches-or-crosses', true]]) {
    test(`second submission handles decoded MySQL JSON strings (${secondAnswer}) and can recover a previously saved attempt`, async t => {
        const { request, checks } = await createApp(t, false, true)
        assert.equal((await request('comprehension-1', { answer: 'all-stations', attempt: 1 })).statusCode, 200)
        // Reproduce the failed request: both attempt rows exist, but finalization failed.
        checks.set('comprehension-1-attempt-2', { answer: JSON.stringify(secondAnswer), is_correct: expectedCorrect })
        const response = await request('comprehension-1', { answer: secondAnswer, attempt: 2 })
        assert.equal(response.statusCode, 200)
        assert.equal(response.json().correct, expectedCorrect)
        assert.equal(response.json().failed, !expectedCorrect)
        assert.equal(JSON.parse(checks.get('comprehension-1').answer), secondAnswer)
        assert.deepEqual((await request('comprehension-1', { answer: secondAnswer, attempt: 2 })).json(), response.json())
    })
}

for (const [key, correct, wrong, next] of [
    ['comprehension-1', 'touches-or-crosses', 'whole-period', '/comprehension-check/check-2.html'],
    ['comprehension-2', 7, 2, '/attention-test/group-1-question.html']
]) {
    test(`${key}: one error survives reload and retry, then a correct second answer unlocks the next step`, async t => {
        const { request, checks } = await createApp(t)
        if (key === 'comprehension-2') checks.set('comprehension-1', { answer: '"touches-or-crosses"', is_correct: true })
        assert.equal((await request(key)).json().attemptsRemaining, 2)
        const first = await request(key, { answer: wrong, attempt: 1 })
        assert.equal(first.statusCode, 200)
        assert.equal(first.json().attemptsRemaining, 1)
        assert.equal(first.json().nextUrl, null)
        assert.equal(checks.has(key), false)
        assert.equal((await request(key)).json().attemptsRemaining, 1)
        // Retrying a lost response must not consume the second attempt.
        assert.deepEqual((await request(key, { answer: wrong, attempt: 1 })).json(), first.json())
        const second = await request(key, { answer: correct, attempt: 2 })
        assert.equal(second.json().correct, true)
        assert.equal(second.json().nextUrl, next)
        assert.equal(checks.get(key).is_correct, true)
        assert.equal(JSON.parse(checks.get(`${key}-attempt-1`).answer), wrong)
        assert.equal(JSON.parse(checks.get(`${key}-attempt-2`).answer), correct)
        assert.equal((await request(key)).json().correct, true)
    })

    test(`${key}: two failures are final and cannot unlock study tasks`, async t => {
        const { request, checks, app } = await createApp(t)
        if (key === 'comprehension-2') checks.set('comprehension-1', { answer: '"touches-or-crosses"', is_correct: true })
        await request(key, { answer: wrong, attempt: 1 })
        const second = (await request(key, { answer: wrong, attempt: 2 })).json()
        assert.equal(second.failed, true)
        assert.equal(second.attemptsRemaining, 0)
        assert.equal(second.nextUrl, 'https://app.prolific.com/submissions/complete?cc=C1GWXOOU')
        assert.equal(checks.get(key).is_correct, false)
        assert.deepEqual((await request(key)).json(), second)
        assert.deepEqual((await request(key, { answer: correct, attempt: 2 })).json(), second)
        const progress = await app.inject({ url: '/study-tasks/progress', headers: { cookie: 'study_participant_id=participant' } })
        assert.equal(progress.json().nextPage, key === 'comprehension-1'
            ? '/comprehension-check/check-1.html' : '/comprehension-check/check-2.html')
    })
}

test('comprehension checks reject provisional results, invalid choices and attempt numbers', async t => {
    const { request, checks } = await createApp(t)
    for (const payload of [
        { answer: 'passed', attempt: 1 }, { answer: 'failed', attempt: 1 },
        { answer: 'unknown', attempt: 1 }, { answer: 'touches-or-crosses' },
        { answer: 'touches-or-crosses', attempt: 3 }
    ]) assert.equal((await request('comprehension-1', payload)).statusCode, 400)
    assert.deepEqual([...checks.keys()], ['video'])
})

test('comprehension pages serve the supplied wording and real local TimeWidget resources', async t => {
    const { app, checks } = await createApp(t)
    for (const number of [1, 2]) {
        const response = await app.inject({ url: `/comprehension-check/check-${number}.html`, headers: { cookie: 'study_participant_id=participant' } })
        assert.equal(response.statusCode, 200)
        assert.match(response.body, /<strong>two attempts<\/strong>/)
        assert.match(response.body, /id="time-widget" inert/)
        assert.doesNotMatch(response.body, /Placeholder|Provisional|\[FIGURE\]/)
        assert.equal([...response.body.matchAll(/name="comprehension-answer"/g)].length, 4)
        for (const [, asset] of response.body.matchAll(/<(?:link|script)\b[^>]*(?:href|src)="([^"]+)"/g)) {
            assert.equal((await app.inject(asset)).statusCode, 200, asset)
        }
        checks.set('comprehension-1', { answer: '"touches-or-crosses"', is_correct: true })
    }
})

test('debug mode retains failed results but offers a local continuation', async t => {
    const { request } = await createApp(t, true)
    await request('comprehension-1', { answer: 'whole-period', attempt: 1 })
    const result = (await request('comprehension-1', { answer: 'whole-period', attempt: 2 })).json()
    assert.equal(result.failed, true)
    assert.equal(result.debugMode, true)
    assert.equal(result.nextUrl, '/comprehension-check/check-2.html')
})

test('figure data illustrate crossing, staying inside, and missing; group counts are 7 and 23', async () => {
    const source = await readFile(new URL('../public/comprehension-check/figures.js', import.meta.url), 'utf8')
    for (const number of [1, 2]) {
        let captured
        const target = {}
        const body = { dataset: { comprehensionFigure: String(number) } }
        const scale = { domain() { return this }, range() { return this } }
        runInNewContext(source, {
            document: { body, getElementById: () => target }, window: {}, console,
            d3: { scaleUtc: () => ({}), utcFormat: () => () => '', scaleOrdinal: () => scale },
            TimeWidget(data, options) { captured = { data, options }; return target }
        })
        assert.equal(body.dataset.ready, 'true')
        assert.equal(target.inert, true)
        const { data, options } = captured
        const brushes = options.filters[0].brushes
        assert.equal(brushes.length, number)
        assert.ok(brushes.every(box => box.mode === 'intersect'))
        assert.ok(brushes.every(box => box.aggregation === 'and'))
        // A station must intersect each box over that box's own time period.
        const stations = [...new Set(data.map(row => row.station))]
        const selected = stations.filter(id => {
            const points = data.filter(row => row.station === id)
            return brushes.every(box => {
                const temperatures = points.filter(point => point.date >= box.selectionDomain[0][0] &&
                    point.date <= box.selectionDomain[1][0]).map(point => point.temperature)
                return Math.max(...temperatures) >= box.selectionDomain[1][1] &&
                    Math.min(...temperatures) <= box.selectionDomain[0][1]
            })
        })
        assert.equal(selected.length, number === 1 ? 2 : 7)
        assert.equal(stations.length - selected.length, number === 1 ? 1 : 23)
        if (number === 1) {
            const crossing = data.filter(row => row.station === 'Crosses the box')
            const inside = data.filter(row => row.station === 'Stays inside the box')
            const outside = data.filter(row => row.station === 'Does not touch the box')
            assert.ok(crossing[4].temperature < 13 && crossing[5].temperature > 20)
            assert.ok(inside.slice(4, 6).every(point => point.temperature >= 13 && point.temperature <= 20))
            assert.ok(outside.slice(4, 6).every(point => point.temperature > 20))
        }
    }
})

for (const [key, field, rawAnswer, answer] of [
    ['attention-1', 'group-behavior', 'combine-across-groups', 'combine-across-groups'],
    ['attention-2', 'selection-mode', 'contains', 'contains'],
    ['comprehension-2', 'comprehension-answer', '2', 2]
]) test(`${key}: the check UI allows its allotted attempts and keeps the final failure visible`, async () => {
    const source = await readFile(new URL('../public/study-checks.js', import.meta.url), 'utf8')
    let submit
    const button = { disabled: true }
    const error = { hidden: true, focus() { this.focused = true } }
    const fieldset = { disabled: false }
    const exit = { hidden: true }
    const failureUrl = 'https://app.prolific.com/submissions/complete?cc=C1GWXOOU'
    let resetCount = 0
    const form = {
        dataset: { studyCheck: key },
        querySelector: selector => selector === 'button[type="submit"]' ? button
            : selector === '.check-error' ? error : selector === 'fieldset' ? fieldset : exit,
        addEventListener: (_type, listener) => { submit = listener },
        reportValidity: () => true, reset: () => { resetCount++ }
    }
    const payloads = []
    let requestCount = 0
    let figureReady
    const dataset = { ready: key === 'attention-1' ? undefined : 'true' }
    runInNewContext(source, {
        document: {
            querySelector: () => form, body: { dataset },
            addEventListener(type, listener, options) {
                assert.equal(type, 'study-figure-ready')
                assert.equal(options.once, true)
                figureReady = listener
            }
        },
        window: { location: { href: 'https://study.example/check.html', origin: 'https://study.example', search: '', assign: () => assert.fail('Failure must remain visible') } },
        URL,
        FormData: class { get(name) { return name === field ? rawAnswer : null } has(name) { return name === field } },
        async fetch(_url, options) {
            if (options.body) payloads.push(JSON.parse(options.body))
            const attemptsRemaining = 2 - requestCount++
            return { ok: true, async json() { return {
                correct: false, failed: attemptsRemaining === 0, attemptsRemaining,
                nextUrl: attemptsRemaining === 0 ? failureUrl : null
            } } }
        }
    })
    await new Promise(resolve => setImmediate(resolve))
    if (key === 'attention-1') {
        assert.equal(button.disabled, true)
        dataset.ready = 'true'
        figureReady()
    }
    assert.equal(button.disabled, false)
    assert.equal(exit.hidden, true)
    await submit({ preventDefault() {} })
    assert.equal(error.hidden, false)
    assert.match(error.textContent, /one attempt remaining/)
    assert.equal(button.disabled, false)
    assert.equal(exit.hidden, true)
    assert.equal(resetCount, 1)
    await submit({ preventDefault() {} })
    assert.equal(fieldset.disabled, true)
    assert.equal(button.hidden, true)
    assert.equal(exit.hidden, false)
    assert.match(error.textContent, /Return submission/)
    assert.equal(error.className, 'check-error check-failure')
    assert.equal(error.focused, true)
    assert.equal(exit.href, failureUrl)
    assert.equal(exit.textContent, 'Return to Prolific')
    assert.deepEqual(payloads, [{ answer, attempt: 1 }, { answer, attempt: 2 }])
})
