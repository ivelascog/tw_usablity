import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

test('attention test pages serve their local styles, real TimeWidget, and images', async t => {
    const app = Fastify()
    app.decorate('mysql', {
        async execute(sql) {
            if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
            if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
            if (sql.includes('SELECT task_number')) return [[1, 2, 3, 4, 5].map(task_number => ({ task_number }))]
            if (sql.includes('FROM study_final_questionnaires')) return [[]]
            if (sql.includes('FROM study_checks')) return [['attention-1', 'video', 'comprehension-1', 'comprehension-2', 'video-2'].map(check_key => ({ check_key }))]
            throw new Error(`Unexpected query: ${sql}`)
        }
    })
    await app.register(routes)
    t.after(() => app.close())
    for (const page of ['group-1-question', 'intersects-question']) {
        const url = `/attention-test/${page}.html`
        const response = await app.inject({ url, headers: { cookie: 'study_participant_id=participant' } })
        assert.equal(response.statusCode, 200)
        assert.match(response.headers['content-type'], /text\/html/)
        assert.match(response.body, /id="time-widget"/)
        for (const [, asset] of response.body.matchAll(/<(?:link|script|img)\b[^>]*\b(?:href|src)="([^"]+)"/g)) {
            const assetUrl = new URL(asset, `http://localhost${url}`).pathname
            const result = await app.inject(assetUrl)
            assert.equal(result.statusCode, 200, assetUrl)
        }
        const image = await app.inject(`/attention-test/${page}.png`)
        assert.equal(image.statusCode, 200)
        assert.match(image.headers['content-type'], /image\/png/)
        assert.equal(image.rawPayload.subarray(1, 4).toString(), 'PNG')
    }
    assert.equal((await app.inject('/README.md')).statusCode, 404)
})

test('task pages and final questionnaire serve their resources from their folders', async t => {
    const app = Fastify()
    let completedTasks = 0
    app.decorate('mysql', {
        async execute(sql) {
            if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
            if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
            if (sql.includes('SELECT task_number')) return [Array.from({ length: completedTasks }, (_, index) => ({ task_number: index + 1 }))]
            if (sql.includes('FROM study_final_questionnaires')) return [[]]
            if (sql.includes('FROM study_checks')) return [['attention-1', 'video', 'comprehension-1', 'comprehension-2', 'video-2', 'attention-2'].map(check_key => ({ check_key }))]
            throw new Error(`Unexpected query: ${sql}`)
        }
    })
    await app.register(routes)
    t.after(() => app.close())
    const pages = Array.from({ length: 9 }, (_, index) => `/tasks/task-${index + 1}.html`)
    pages.push('/tasks/task-7-part-2.html', '/tasks/task-8-part-2.html', '/tasks/task-9-part-2.html')
    pages.push('/final-questionnaire/final-questionnaire.html')
    for (const url of pages) {
        completedTasks = url.includes('/tasks/') ? Number(url.match(/task-(\d+)/)[1]) - 1 : 9
        const response = await app.inject({ url, headers: { cookie: 'study_participant_id=participant' } })
        assert.equal(response.statusCode, 200, url)
        if (url.includes('/tasks/')) {
            // Enunciados y formularios deben llegar completos en el HTML,
            // para poder controlar su formato sin generarlos con JavaScript.
            assert.match(response.body, /<div id="task-prompt">\s*<p>\S/)
            assert.match(response.body, /<form id="task-response-form">/)
            assert.match(response.body, /data-reference-guide/)
            const number = Number(url.match(/task-(\d+)/)[1])
            assert.equal([...response.body.matchAll(/name="answer"/g)].length, number === 6 ? 3 : 1)
            if (number >= 7) {
                const part = url.includes('-part-2') ? 2 : 1
                assert.match(response.body, new RegExp(`data-task-part="${part}"`))
                assert.match(response.body, new RegExp(`id="task-answer-${part - 1}"`))
                const prompt = response.body.match(/<div id="task-prompt">([\s\S]*?)<\/div>/)[1]
                if (number === 7) {
                    assert.equal(prompt.includes('2024'), part === 2)
                    assert.equal(prompt.includes('Create a single selection of weather stations'), part === 1)
                }
                assert.equal(prompt.includes('<strong>Part A.</strong>'), part === 1)
                assert.equal(prompt.includes('<strong>Part B.</strong>'), part === 2)
            }
            assert.equal([...response.body.matchAll(/name="difficulty"/g)].length, 5)
            assert.equal([...response.body.matchAll(/name="confidence"/g)].length, 5)
            assert.match(response.body, /How confident are you that your answer is correct\?/)
            assert.match(response.body, /1 = Very unconfident — 5 = Very confident/)
            assert.doesNotMatch(response.body, /name="believesCorrect"/)
            assert.match(response.body, /id="finish-task" type="submit"/)
            assert.doesNotMatch(response.body, /\{\{task-|<template id="task-answers">/)
            assert.equal([...response.body.matchAll(/id="task-title"/g)].length, 1)
            assert.match(response.body, new RegExp(`data-task-number="${number}"`))
            const displayNumber = number <= 5 ? number + 3 : number + 4
            assert.ok(response.body.includes(`<title>Task ${displayNumber} · TimeWidget</title>`))
            assert.ok(response.body.includes(`<h1 id="task-title">Task ${displayNumber}</h1>`))
        }
        for (const [, asset] of response.body.matchAll(/<(?:link|script|img)\b[^>]*\b(?:href|src)="([^"]+)"/g)) {
            if (asset.startsWith('https://') || asset === '/time-widget.js') continue
            const assetUrl = new URL(asset, `http://localhost${url}`).pathname
            assert.equal((await app.inject(assetUrl)).statusCode, 200, assetUrl)
        }
    }
    for (const [oldUrl, newUrl] of [
        ['/task-1.html', '/tasks/task-1.html'],
        ['/final-questionnaire.html', '/final-questionnaire/final-questionnaire.html']
    ]) {
        const result = await app.inject(`${oldUrl}?PROLIFIC_PID=example`)
        assert.equal(result.statusCode, 302)
        assert.equal(result.headers.location, `${newUrl}?PROLIFIC_PID=example`)
    }
    assert.equal((await app.inject('/tasks/task-10.html')).statusCode, 404)
    assert.equal((await app.inject('/tasks/task-6-part-2.html')).statusCode, 404)
    completedTasks = 0
    const lockedPart = await app.inject({ url: '/tasks/task-7-part-2.html', headers: { cookie: 'study_participant_id=participant' } })
    assert.equal(lockedPart.statusCode, 302)
    assert.equal(lockedPart.headers.location, '/tasks/task-1.html')
})
