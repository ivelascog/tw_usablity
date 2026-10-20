import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'

process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

const questionnaire = {
    understood_purpose: 3, understood_semantics: 3, understood_aggregation: 3,
    understood_groups: 3, pattern_reuse: 3, easy_to_learn: 3,
    without_assistance: 3, confident_other_dataset: 3,
    most_confusing: '', most_useful: '', improvements: ''
}

for (const [seconds, code] of [[1199, 'CS6GOTW0'], [1200, 'CIIULKB9'], [1201, 'CIIULKB9']]) {
    test(`completion after ${seconds} seconds returns ${code} on submit, retry and revisit`, async t => {
        let submitted = false
        let allTasksCompleted = false
        const app = Fastify()
        app.decorate('mysql', {
            async execute(sql, values) {
                if (sql.includes('TIMESTAMPDIFF')) {
                    assert.equal(submitted, true)
                    assert.match(sql, /p\.first_seen_at, q\.submitted_at/)
                    assert.deepEqual(values, ['participant'])
                    return [[{ total_seconds: seconds }]]
                }
                if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
                if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
                if (sql.includes('SELECT task_number')) return [Array.from({ length: allTasksCompleted ? 9 : 8 }, (_, i) => ({ task_number: i + 1 }))]
                if (sql.includes('FROM study_final_questionnaires')) return [submitted ? [{ participant_token: 'participant' }] : []]
                if (sql.includes('FROM study_checks')) return [['attention-1', 'video', 'comprehension-1', 'comprehension-2', 'attention-2'].map(check_key => ({ check_key }))]
                if (sql.startsWith('INSERT INTO study_final_questionnaires')) {
                    // Retrying must preserve the original completion timestamp.
                    assert.doesNotMatch(sql.split('ON DUPLICATE KEY UPDATE')[1], /submitted_at/)
                    submitted = true
                    return [{ affectedRows: 1 }]
                }
                throw new Error(`Unexpected query: ${sql}`)
            }
        })
        await app.register(routes)
        t.after(() => app.close())
        const headers = { cookie: 'study_participant_id=participant' }
        const submit = () => app.inject({ method: 'POST', url: '/final-questionnaire', headers, payload: questionnaire })
        assert.equal((await submit()).statusCode, 409)
        assert.equal(submitted, false)
        allTasksCompleted = true
        const completionUrl = `https://app.prolific.com/submissions/complete?cc=${code}`
        for (let attempt = 0; attempt < 2; attempt++) {
            const response = await submit()
            assert.equal(response.statusCode, 200)
            assert.deepEqual(response.json(), { completionUrl })
        }
        const revisit = await app.inject({ url: '/final-questionnaire/final-questionnaire.html?PROLIFIC_PID=example', headers })
        assert.equal(revisit.statusCode, 302)
        assert.equal(revisit.headers.location, completionUrl)
    })
}
