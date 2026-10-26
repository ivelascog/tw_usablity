import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { runInNewContext } from 'node:vm'
import { createHash } from 'node:crypto'

process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

async function setup(t) {
    const participants = []
    const consents = []
    const app = Fastify()
    app.decorate('mysql', {
        async execute(sql, values) {
            if (sql.startsWith('INSERT INTO study_participants')) {
                participants.push({ participant_token: values[0], prolific_pid: values[1], study_id: values[2], session_id: values[3] })
                return [{ affectedRows: 1 }]
            }
            if (sql.includes('FROM study_participants')) {
                return [participants.filter(row => values.length === 1 ? row.participant_token === values[0] :
                    row.prolific_pid === values[0] && row.study_id === values[1] && row.session_id === values[2])]
            }
            if (sql.startsWith('INSERT INTO study_consents')) {
                consents.push({ participant_token: values[0], version: values[1], decision: values[2], confirmations: JSON.parse(values[3]) })
                return [{ affectedRows: 1 }]
            }
            if (sql.includes('FROM study_consents')) return [consents.filter(row => row.participant_token === values[0]).slice(-1)]
            throw new Error(`Unexpected study data access: ${sql}`)
        }
    })
    await app.register(routes)
    t.after(() => app.close())
    const page = await app.inject('/informed-consent/informed-consent.html')
    const version = page.body.match(/data-version="([a-f0-9]{64})"/)[1]
    const payload = { decision: 'accepted', confirmations: [1], version,
        prolificPid: 'prolific-id', studyId: 'study-id', sessionId: 'session-id' }
    return { app, participants, consents, page, payload }
}

test('consent is the study entry point and all form resources are available', async t => {
    const { app, page } = await setup(t)
    const entry = await app.inject('/?PROLIFIC_PID=example&STUDY_ID=study')
    assert.equal(entry.headers.location, '/informed-consent/informed-consent.html?PROLIFIC_PID=example&STUDY_ID=study')
    assert.equal(page.statusCode, 200)
    assert.match(page.body, /sofia.bayona@urjc.es/)
    assert.equal([...page.body.matchAll(/type="checkbox"/g)].length, 1)
    for (const file of ['informed-consent.js', 'informed-consent.css', 'participant-information.txt']) {
        assert.equal((await app.inject(`/informed-consent/${file}`)).statusCode, 200)
    }
    for (const path of ['/index.html', '/instructions.html', '/introduction.html', '/tasks/task-1.html', '/final-questionnaire/final-questionnaire.html']) {
        assert.equal((await app.inject(path)).headers.location, '/informed-consent/informed-consent.html')
    }
    assert.equal((await app.inject({ method: 'POST', url: '/participants', payload: {} })).statusCode, 403)
})

test('the consent page and downloadable copy contain the revised information and declarations', async t => {
    const { app, page, payload } = await setup(t)
    const download = await app.inject('/informed-consent/participant-information.txt')
    const text = download.body.replaceAll('\r\n', '\n')
    assert.equal(payload.version, createHash('sha256').update(text).digest('hex'))
    for (const content of [
        'Evaluation of the Usability of TimeWidget for the Exploration of Temporal Data',
        'Dr. Sofía Bayona Beriso', 'sofia.bayona@urjc.es',
        'Regulation (EU) 2016/679 of 27 April 2016 (General Data Protection Regulation)', 'Organic Law 3/2018',
        'Spanish Data Protection Agency', 'Data Protection Officer',
        'two years after the completion of the study'
    ]) {
        assert.ok(page.body.includes(content), content)
        assert.ok(text.includes(content), content)
    }
    assert.doesNotMatch(page.body + text, /ivan\.velasco@urjc\.es/)
    // Every visible information paragraph and checkbox declaration must also be
    // included in the copy whose hash is saved with the participant's decision.
    const article = page.body.match(/<article[^>]*>([\s\S]*?)<\/article>/)[1]
    const declarations = page.body.match(/<fieldset id="consent-confirmations">([\s\S]*?)<\/fieldset>/)[1]
    const revocation = page.body.match(/<section aria-labelledby="revocation-heading">([\s\S]*?)<\/section>/)[1]
    for (const match of (article + declarations + revocation).matchAll(/<(?:p|li|span)>([\s\S]*?)<\/(?:p|li|span)>/g)) {
        const paragraph = match[1].replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&quot;', '"')
        assert.ok(text.replace(/\s+/g, '').includes(paragraph.replace(/\s+/g, '')), paragraph)
    }
    assert.match(page.body, /On my own behalf/)
    assert.match(revocation, /revoke the informed consent previously granted/)
    assert.doesNotMatch(page.body, /type="(?:text|email)"/)
    assert.doesNotMatch(page.body + text, /This online form records|provide your participant ID|I confirm that:|can download and keep|I understand how my personal data/)
    assert.doesNotMatch(page.body, /Full name of|Inon of of|by means of my signature|name of the participant/)
    const ids = new Set([...page.body.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]))
    for (const match of page.body.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(match[1]), match[1])
    assert.ok(text.includes('c/Tulipán s/n 28933 Móstoles'))
})

test('the first page redirects incompatible devices and browsers to Prolific', async t => {
    const { page } = await setup(t)
    const script = page.body.match(/<script>([\s\S]*?)<\/script>/)[1]
    for (const [navigator, compatible] of [
        [{ userAgent: 'Windows NT 10.0 Chrome/130.0' }, true],
        [{ userAgent: 'Macintosh Chrome/130.0' }, true],
        [{ userAgent: 'Linux Chrome/130.0', userAgentData: { brands: [{ brand: 'Google Chrome' }] } }, true],
        [{ userAgent: 'Android Mobile Chrome/130.0' }, false],
        [{ userAgent: 'iPhone Mobile Safari/604.1' }, false],
        [{ userAgent: 'iPad Mobile Safari/604.1' }, false],
        [{ userAgent: 'Windows NT 10.0 Firefox/130.0' }, false],
        [{ userAgent: 'Macintosh Version/18.0 Safari/605.1' }, false],
        [{ userAgent: 'Windows NT 10.0 Chrome/130.0 Edg/130.0' }, false],
        [{ userAgent: 'Windows NT 10.0 Chrome/130.0', userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Microsoft Edge' }] } }, false]
    ]) {
        const redirects = []
        runInNewContext(script, { navigator, window: { location: { replace: url => redirects.push(url) } } })
        assert.deepEqual(redirects, compatible ? [] : ['https://app.prolific.com/submissions/complete?cc=C1LT1PIY'], navigator.userAgent)
    }
})

test('accepting requires all confirmations and the current document version', async t => {
    const { app, payload, participants, consents } = await setup(t)
    for (const invalid of [
        { ...payload, confirmations: [] },
        { ...payload, confirmations: [1, 1, 1, 1, 1, 1, 1] },
        { ...payload, version: 'outdated' },
        { ...payload, decision: 'maybe' }
    ]) {
        assert.equal((await app.inject({ method: 'POST', url: '/informed-consent', payload: invalid })).statusCode, 400)
    }
    assert.equal(participants.length, 0)
    assert.equal(consents.length, 0)
})

test('declining without a session collects no participant or study data', async t => {
    const { app, payload, participants, consents } = await setup(t)
    const result = await app.inject({ method: 'POST', url: '/informed-consent', payload: { ...payload, decision: 'declined', confirmations: [] } })
    assert.deepEqual(result.json(), { accepted: false, completionUrl: 'https://app.prolific.com/submissions/complete?cc=CM38B91O' })
    assert.match(result.headers['set-cookie'], /Max-Age=0/)
    assert.equal(participants.length, 0)
    assert.equal(consents.length, 0)
})

test('acceptance is recorded, the same session is reused, and withdrawal blocks access', async t => {
    const { app, payload, participants, consents } = await setup(t)
    const result = await app.inject({ method: 'POST', url: '/informed-consent', payload })
    assert.deepEqual(result.json(), { accepted: true, nextUrl: '/instructions.html' })
    assert.equal(participants[0].prolific_pid, 'prolific-id')
    assert.equal(consents[0].version, payload.version)
    assert.deepEqual(consents[0].confirmations, [1])
    const cookie = result.headers['set-cookie'].split(';')[0]
    assert.equal((await app.inject({ url: '/instructions.html', headers: { cookie } })).statusCode, 200)
    assert.equal((await app.inject({ method: 'POST', url: '/participants', payload, headers: { cookie } })).statusCode, 204)
    assert.equal(participants.length, 1)
    const declined = await app.inject({ method: 'POST', url: '/informed-consent', headers: { cookie }, payload: { ...payload, decision: 'declined', confirmations: [] } })
    assert.equal(declined.statusCode, 200)
    assert.deepEqual(declined.json(), { accepted: false, completionUrl: 'https://app.prolific.com/submissions/complete?cc=CM38B91O' })
    assert.match(declined.headers['set-cookie'], /Max-Age=0/)
    assert.deepEqual(consents.map(row => row.decision), ['accepted', 'declined'])
    const instructions = await app.inject({ url: '/instructions.html', headers: { cookie } })
    assert.equal(instructions.headers.location, '/informed-consent/informed-consent.html')
    const answer = await app.inject({ method: 'POST', url: '/study-tasks/1/answer', headers: { cookie }, payload: { answers: [1], completionSeconds: 5 } })
    assert.equal(answer.statusCode, 400)
})

test('debug mode allows study pages without accepted consent', async t => {
    const previousMode = process.env.STUDY_DEBUG_MODE
    process.env.STUDY_DEBUG_MODE = 'true'
    const { default: debugRoutes } = await import('../src/routes.js?consent-debug-check')
    process.env.STUDY_DEBUG_MODE = previousMode
    const app = Fastify()
    app.decorate('mysql', {
        async execute(sql) {
            if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
            if (sql.includes('FROM study_consents')) throw new Error('Debug navigation must not require consent')
            if (sql.includes('SELECT task_number') || sql.includes('FROM study_checks') || sql.includes('FROM study_final_questionnaires')) return [[]]
            throw new Error(`Unexpected query: ${sql}`)
        }
    })
    await app.register(debugRoutes)
    t.after(() => app.close())
    const headers = { cookie: 'study_participant_id=participant' }
    for (const path of ['/instructions.html', '/introduction.html', '/tasks/task-9.html', '/final-questionnaire/final-questionnaire.html']) {
        const response = await app.inject({ url: `${path}?PROLIFIC_PID=example`, headers })
        assert.equal(response.statusCode, 200)
        assert.match(response.body, /Debug study navigation/)
    }
    assert.equal((await app.inject({ method: 'POST', url: '/participants', headers, payload: {} })).statusCode, 204)
    assert.equal((await app.inject({ url: '/tasks/task-9.html', headers })).statusCode, 200)
})
