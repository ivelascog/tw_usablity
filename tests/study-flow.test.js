import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { nextStudyPage } from '../src/study-flow.js'

process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

test('the study orders both attention and comprehension checks', () => {
    const beforeTasks = ['video', 'comprehension-1', 'comprehension-2', 'attention-1']
    const paths = ['/introduction.html', '/comprehension-check/check-1.html', '/comprehension-check/check-2.html', '/attention-test/group-1-question.html', '/tasks/task-1.html']
    for (let i = 0; i <= 4; i++) {
        assert.equal(nextStudyPage({ nextTaskNumber: 1, completedTaskNumbers: [], completedChecks: beforeTasks.slice(0, i) }), paths[i])
    }
    assert.equal(nextStudyPage({ nextTaskNumber: 4, completedTaskNumbers: [1, 2, 3], completedChecks: beforeTasks }), '/tasks/task-4.html')
    const progress = { nextTaskNumber: 6, completedTaskNumbers: [1, 2, 3, 4, 5], completedChecks: beforeTasks }
    assert.equal(nextStudyPage(progress), '/additional-video.html')
    progress.completedChecks.push('video-2')
    assert.equal(nextStudyPage(progress), '/attention-test/intersects-question.html')
    progress.completedChecks.push('attention-2')
    assert.equal(nextStudyPage(progress), '/tasks/task-6.html')
})

{
    const key = 'attention-1'
    const answer = 0
    test(`failing ${key} preserves the original answer and offers manual return to Prolific`, async t => {
        const checks = new Map(['video', 'comprehension-1', 'comprehension-2'].map(check_key => [
            check_key, { check_key, is_correct: true }
        ]))
        const app = Fastify()
        app.decorate('mysql', {
            async execute(sql, values) {
                if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
                if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
                if (sql.includes('SELECT task_number') || sql.includes('FROM study_final_questionnaires')) return [[]]
                if (sql.includes('FROM study_checks')) return [[...checks.values()]
                    .filter(row => !sql.includes('check_key IN') || values.slice(1).includes(row.check_key))]
                if (sql.startsWith('INSERT INTO study_checks')) {
                    const [, check_key, answer, is_correct] = values
                    if (!checks.has(check_key)) checks.set(check_key, { check_key, answer, is_correct })
                    return [{ affectedRows: 1 }]
                }
                throw new Error(`Unexpected query: ${sql}`)
            }
        })
        await app.register(routes)
        t.after(() => app.close())
        const headers = { cookie: 'study_participant_id=participant' }
        const url = `/study-checks/${key}`
        const post = (answer, attempt) => app.inject({ method: 'POST', url, headers, payload: { answer, attempt } })
        assert.equal((await app.inject({ url, headers })).json().attemptsRemaining, 2)
        assert.equal((await post(answer, 1)).json().attemptsRemaining, 1)
        assert.equal((await app.inject({ url, headers })).json().attemptsRemaining, 1)
        assert.equal((await app.inject({ url: '/tasks/task-1.html', headers })).headers.location, '/attention-test/group-1-question.html')
        const response = await post(answer, 2)
        assert.equal(response.statusCode, 200)
        const failed = { correct: false, failed: true, attemptsRemaining: 0, nextUrl: 'https://app.prolific.com/submissions/complete?cc=C1GWXOOU', debugMode: false }
        assert.deepEqual(response.json(), failed)
        assert.deepEqual((await app.inject({ url, headers })).json(), failed)
        assert.deepEqual((await post(2, 2)).json(), failed)
        assert.equal((await app.inject({ url: '/tasks/task-1.html', headers })).headers.location, '/attention-test/group-1-question.html')
        assert.equal(JSON.parse(checks.get(key).answer), answer)
        assert.equal(checks.get(key).is_correct, false)
    })
}

for (const passOnLastAttempt of [true, false]) {
    test(`the study enforces the order and saves two attention check attempts (passes: ${passOnLastAttempt})`, async t => {
        const checks = new Map()
        let completedTasks = []
        const app = Fastify()
        app.decorate('mysql', {
            async execute(sql, values) {
                if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
                if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
                if (sql.includes('SELECT task_number')) return [completedTasks.map(task_number => ({ task_number }))]
                if (sql.includes('FROM study_final_questionnaires')) return [[]]
                if (sql.includes('FROM study_checks')) return [[...checks].filter(([key]) => !sql.includes('check_key IN') || values.slice(1).includes(key))
                    .map(([check_key, value]) => ({ check_key, answer: JSON.stringify(value.answer), is_correct: value.correct }))]
                if (sql.startsWith('INSERT INTO study_checks')) {
                    if (!checks.has(values[1])) checks.set(values[1], { answer: values[2] === null ? null : JSON.parse(values[2]), correct: values[3] })
                    return [{ affectedRows: 1 }]
                }
                throw new Error(`Unexpected query: ${sql}`)
            }
        })
        await app.register(routes)
        t.after(() => app.close())
        const headers = { cookie: 'study_participant_id=participant' }
        const post = (key, answer = null, attempt = 1) => app.inject({ method: 'POST', url: `/study-checks/${key}`, headers, payload: { answer, attempt } })
        const get = url => app.inject({ url, headers })
        const attentionPage = '/attention-test/group-1-question.html'
        assert.equal((await get('/introduction.html')).statusCode, 200)
        assert.equal((await get(`${attentionPage}?PROLIFIC_PID=example`)).headers.location, '/introduction.html?PROLIFIC_PID=example')
        assert.equal((await get('/study-checks/attention-1')).statusCode, 409)
        assert.equal((await post('attention-1')).statusCode, 400)
        assert.equal((await post('attention-1', 'compare-selections')).statusCode, 409)
        assert.equal((await post('comprehension-2', 7)).statusCode, 409)
        assert.equal((await post('video')).json().nextUrl, '/comprehension-check/check-1.html')
        assert.equal((await post('comprehension-1')).statusCode, 400)
        assert.equal((await post('comprehension-1', 'unknown')).statusCode, 400)
        assert.equal((await post('comprehension-1', 'touches-or-crosses')).json().nextUrl, '/comprehension-check/check-2.html')
        assert.equal((await get(attentionPage)).headers.location, '/comprehension-check/check-2.html')
        assert.equal((await post('comprehension-2', 7)).json().nextUrl, attentionPage)
        assert.deepEqual(checks.get('comprehension-1'), { answer: 'touches-or-crosses', correct: true })
        assert.equal((await get(attentionPage)).statusCode, 200)
        assert.equal((await get('/tasks/task-1.html')).headers.location, attentionPage)
        assert.equal((await post('attention-1', 'compare-selections')).json().nextUrl, '/tasks/task-1.html')
        assert.deepEqual(checks.get('attention-1'), { answer: 'compare-selections', correct: true })
        assert.equal((await get('/tasks/task-1.html')).statusCode, 200)
        assert.equal((await post('attention-2', 'intersects')).statusCode, 409)
        assert.equal((await post('video-2')).statusCode, 409)
        completedTasks = [1, 2, 3, 4, 5]
        assert.equal((await get('/tasks/task-6.html?PROLIFIC_PID=example')).headers.location, '/additional-video.html?PROLIFIC_PID=example')
        assert.equal((await get('/additional-video.html')).statusCode, 200)
        assert.equal((await post('attention-2', 'intersects')).statusCode, 409)
        assert.equal((await post('video-2')).json().nextUrl, '/attention-test/intersects-question.html')
        assert.equal((await get('/tasks/task-6.html')).headers.location, '/attention-test/intersects-question.html')
        const status = () => get('/study-checks/attention-2')
        assert.equal((await status()).json().attemptsRemaining, 2)
        const first = (await post('attention-2', 'contains', 1)).json()
        assert.equal(first.nextUrl, null)
        assert.equal(first.failed, false)
        assert.equal(first.attemptsRemaining, 1)
        assert.deepEqual((await status()).json(), first)
        assert.deepEqual((await post('attention-2', 'contains', 1)).json(), first)
        const answer = passOnLastAttempt ? 'intersects' : 'contains'
        const result = (await post('attention-2', answer, 2)).json()
        assert.equal(result.failed, !passOnLastAttempt)
        assert.equal(result.nextUrl, passOnLastAttempt ? '/tasks/task-6.html' : 'https://app.prolific.com/submissions/complete?cc=C1GWXOOU')
        assert.deepEqual(checks.get('attention-2'), { answer, correct: passOnLastAttempt })
        assert.deepEqual((await status()).json(), result)
        assert.equal((await post('attention-2', 'intersects', 3)).statusCode, 400)
        const nextTask = await get('/tasks/task-6.html')
        if (passOnLastAttempt) assert.equal(nextTask.statusCode, 200)
        else assert.equal(nextTask.headers.location, '/attention-test/intersects-question.html')
    })
}
