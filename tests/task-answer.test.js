import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'

process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

async function createApp(t, savedAnswer = null, nextTaskNumber = 1) {
    const writes = []
    const app = Fastify()
    app.decorate('mysql', {
        async execute(sql, values) {
            if (sql.includes('FROM study_checks')) return [['attention-1', 'video', 'comprehension-1', 'comprehension-2', 'video-2', 'attention-2'].map(check_key => ({ check_key }))]
            if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
            if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
            if (sql.includes('SELECT completion_seconds')) return [savedAnswer ? [savedAnswer] : []]
            if (sql.includes('SELECT task_number')) return [Array.from({ length: nextTaskNumber - 1 }, (_, index) => ({ task_number: index + 1 }))]
            if (sql.includes('FROM study_final_questionnaires')) return [[]]
            writes.push({ sql, values })
            return [{ insertId: 1, affectedRows: 1 }]
        }
    })
    await app.register(routes)
    t.after(() => app.close())
    const request = (url, payload, method = 'POST') => app.inject({
        method, url, payload, headers: { cookie: 'study_participant_id=participant' }
    })
    return { request, writes }
}

test('answer submission stores time and result before the feedback is supplied', async t => {
    const { request, writes } = await createApp(t)
    const result = await request('/study-tasks/1/answer', {
        completionSeconds: 27, answers: [0], finalResult: { selectedTimeBoxes: [] }
    })
    assert.equal(result.statusCode, 204)
    const update = writes.find(write => write.sql.startsWith('UPDATE'))
    assert.deepEqual(update.values, [27, 27, '0', '{"selectedTimeBoxes":[]}', 1, false])
    // A retried submission must retain the first saved duration and answer.
    assert.match(update.sql, /completion_seconds IS NULL/)
})

test('answer endpoint rejects missing answers, negative time, and locked tasks', async t => {
    const { request, writes } = await createApp(t)
    for (const payload of [
        { completionSeconds: -1, answers: [1] },
        { completionSeconds: 10, answers: [] },
        { completionSeconds: 10, answers: [1.5] }
    ]) assert.equal((await request('/study-tasks/1/answer', payload)).statusCode, 400)
    assert.equal((await request('/study-tasks/2/answer', { completionSeconds: 10, answers: [1] })).statusCode, 409)
    assert.equal(writes.length, 0)
})

test('saved answer is recoverable without completing or unlocking the next task', async t => {
    const { request } = await createApp(t, {
        completion_seconds: 27, response: '["Group 1",12,8]', final_status: '{"brushGroups":[]}'
    }, 6)
    const result = await request('/study-tasks/6/answer', undefined, 'GET')
    assert.equal(result.statusCode, 200)
    assert.equal(result.headers['cache-control'], 'no-store')
    assert.deepEqual(result.json(), { answer: { completionSeconds: 27, answers: ['Group 1', 12, 8], finalResult: { brushGroups: [] } } })
    assert.equal((await request('/study-tasks/progress', undefined, 'GET')).json().nextTaskNumber, 6)
})

test('task 6 requires a group comparison and two counts, and completes with the saved answer', async t => {
    const saved = { completion_seconds: 27, response: '["Group 1",12,8]', final_status: null }
    const { request, writes } = await createApp(t, saved, 6)
    for (const answers of [[12, 8], ['Group A', 12, 8], ['Group 1', -1, 8], ['Group 1', 12, '8']]) {
        assert.equal((await request('/study-tasks/6/answer', { completionSeconds: 27, answers })).statusCode, 400)
    }
    assert.equal(writes.length, 0)
    assert.equal((await request('/study-tasks/6/answer', {
        completionSeconds: 27, answers: ['Group 1', 12, 8]
    })).statusCode, 204)
    assert.equal(writes.find(write => write.sql.startsWith('UPDATE')).values[2], '["Group 1",12,8]')
    assert.equal((await request('/study-tasks/6/complete', {
        taskResponse: { difficulty: 5, confidence: 3, believesCorrect: true, comments: '' }
    })).statusCode, 204)
    assert.deepEqual(writes.filter(write => write.sql.startsWith('UPDATE')).at(-1).values, [3, 5, true, '', 1])
})

test('completion requires a saved answer and valid feedback', async t => {
    const { request } = await createApp(t)
    assert.equal((await request('/study-tasks/1/complete', { taskResponse: {} })).statusCode, 409)
    const saved = await createApp(t, { completion_seconds: 27, response: 12, final_status: null })
    assert.equal((await saved.request('/study-tasks/1/complete', { taskResponse: {} })).statusCode, 400)
})

test('completion accepts ease and confidence without a correctness question', async t => {
    const { request, writes } = await createApp(t, { completion_seconds: 27, response: 12, final_status: null })
    const result = await request('/study-tasks/1/complete', {
        taskResponse: { difficulty: 4, confidence: 5, comments: '' }
    })
    assert.equal(result.statusCode, 204)
    assert.deepEqual(writes.find(write => write.sql.startsWith('UPDATE')).values, [5, 4, null, '', 1])
})

test('completion accepts ease and comments without confidence', async t => {
    const { request, writes } = await createApp(t, { completion_seconds: 27, response: 12, final_status: null })
    const result = await request('/study-tasks/1/complete', {
        taskResponse: { difficulty: 4, comments: '' }
    })
    assert.equal(result.statusCode, 204)
    assert.deepEqual(writes.find(write => write.sql.startsWith('UPDATE')).values, [null, 4, null, '', 1])
})

test('feedback cannot overwrite the saved duration, answer, or widget state', async t => {
    const { request, writes } = await createApp(t, { completion_seconds: 27, response: 12, final_status: null })
    const result = await request('/study-tasks/1/complete', {
        completionSeconds: 999,
        finalResult: { changed: true },
        taskResponse: { answers: [999], answer: 999, difficulty: 3, confidence: 4, believesCorrect: true, comments: 'Done' }
    })
    assert.equal(result.statusCode, 204)
    const update = writes.find(write => write.sql.startsWith('UPDATE'))
    const setClause = update.sql.split('WHERE')[0]
    assert.doesNotMatch(setClause, /completion_seconds|response =|final_status/)
    assert.deepEqual(update.values, [4, 3, true, 'Done', 1])
})
