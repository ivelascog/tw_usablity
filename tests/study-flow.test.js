import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { nextStudyPage } from '../src/study-flow.js'

process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

test('the study orders both attention and comprehension checks', () => {
    const beforeTasks = ['attention-1', 'video', 'comprehension-1', 'comprehension-2']
    const paths = ['/attention-test/group-1-question.html', '/introduction.html', '/comprehension-check/check-1.html', '/comprehension-check/check-2.html', '/tasks/task-1.html']
    for (let i = 0; i <= 4; i++) {
        assert.equal(nextStudyPage({ nextTaskNumber: 1, completedTaskNumbers: [], completedChecks: beforeTasks.slice(0, i) }), paths[i])
    }
    assert.equal(nextStudyPage({ nextTaskNumber: 4, completedTaskNumbers: [1, 2, 3], completedChecks: beforeTasks }), '/attention-test/intersects-question.html')
    assert.equal(nextStudyPage({ nextTaskNumber: 4, completedTaskNumbers: [1, 2, 3], completedChecks: [...beforeTasks, 'attention-2'] }), '/tasks/task-4.html')
})

for (const [key, answer, completedChecks, completedTasks] of [
    ['attention-1', 0, [], []],
    ['attention-2', 'contains', ['attention-1', 'video', 'comprehension-1', 'comprehension-2'], [1, 2, 3]]
]) {
    test(`failing ${key} saves the incorrect answer and returns the Prolific failure URL`, async t => {
        let savedCheck
        const app = Fastify()
        app.decorate('mysql', {
            async execute(sql, values) {
                if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
                if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
                if (sql.includes('SELECT task_number')) return [completedTasks.map(task_number => ({ task_number }))]
                if (sql.includes('FROM study_final_questionnaires')) return [[]]
                if (sql.includes('FROM study_checks')) return [completedChecks.map(check_key => ({ check_key }))]
                if (sql.startsWith('INSERT INTO study_checks')) {
                    savedCheck = values
                    return [{ affectedRows: 1 }]
                }
                throw new Error(`Unexpected query: ${sql}`)
            }
        })
        await app.register(routes)
        t.after(() => app.close())
        const response = await app.inject({
            method: 'POST', url: `/study-checks/${key}`,
            headers: { cookie: 'study_participant_id=participant' }, payload: { answer }
        })
        assert.equal(response.statusCode, 200)
        const code = key.startsWith('comprehension-') ? 'C1GWXOOU' : 'CV2E0QRH'
        assert.deepEqual(response.json(), { nextUrl: `https://app.prolific.com/submissions/complete?cc=${code}` })
        assert.equal(savedCheck[1], key)
        assert.equal(JSON.parse(savedCheck[2]), answer)
        assert.equal(savedCheck[3], false)
    })
}

test('step submissions save answers, enforce order, and resume at attention check 2', async t => {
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
    const post = (key, answer = null) => app.inject({ method: 'POST', url: `/study-checks/${key}`, headers, payload: { answer, attempt: 1 } })
    assert.equal((await app.inject({ url: '/introduction.html', headers })).headers.location, '/attention-test/group-1-question.html')
    assert.equal((await post('attention-1')).statusCode, 400)
    assert.equal((await post('comprehension-2', 7)).statusCode, 409)
    assert.equal((await post('attention-1', 2)).json().nextUrl, '/introduction.html')
    assert.deepEqual(checks.get('attention-1'), { answer: 2, correct: true })
    assert.equal((await post('video')).json().nextUrl, '/comprehension-check/check-1.html')
    assert.equal((await post('comprehension-1')).statusCode, 400)
    assert.equal((await post('comprehension-1', 'unknown')).statusCode, 400)
    assert.equal((await post('comprehension-1', 'touches-or-crosses')).json().nextUrl, '/comprehension-check/check-2.html')
    assert.equal((await post('comprehension-2', 7)).json().nextUrl, '/tasks/task-1.html')
    assert.deepEqual(checks.get('comprehension-1'), { answer: 'touches-or-crosses', correct: true })
    assert.equal((await post('attention-2', 'intersects')).statusCode, 409)
    completedTasks = [1, 2, 3]
    assert.equal((await app.inject({ url: '/tasks/task-4.html?PROLIFIC_PID=example', headers })).headers.location, '/attention-test/intersects-question.html?PROLIFIC_PID=example')
    assert.equal((await post('attention-2', 'intersects')).json().nextUrl, '/tasks/task-4.html')
    assert.deepEqual(checks.get('attention-2'), { answer: 'intersects', correct: true })
    assert.equal((await app.inject({ url: '/tasks/task-4.html', headers })).statusCode, 200)
    assert.equal((await app.inject({ url: '/study-tasks/progress', headers })).json().nextPage, '/tasks/task-4.html')
})
