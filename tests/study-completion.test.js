import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { createFinalQuestionnaireTable, createParticipantSession, getStudyCompletionSeconds } from '../src/database.js'

process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

const questionnaire = {
    understood_purpose: 3, understood_semantics: 3, understood_aggregation: 3,
    understood_groups: 3, pattern_reuse: 2, pattern_inversion: 5, easy_to_learn: 3,
    without_assistance: 3, confident_other_dataset: 3,
    most_confusing: '', most_useful: '', improvements: ''
}

test('questionnaire migration copies legacy pattern scores and preserves separate scores on restart', async () => {
    let hasInversion = false
    let alterCount = 0
    const legacy = { pattern_reuse: 2, most_useful: 'TimeBoxes', submitted_at: '2026-11-17 12:00:00' }
    const rows = [{ ...legacy }]
    const mysql = {
        async query(sql) {
            if (sql.startsWith('CREATE TABLE IF NOT EXISTS')) {
                assert.match(sql, /pattern_inversion TINYINT UNSIGNED NULL/)
                return
            }
            if (sql.startsWith('SHOW COLUMNS')) return [hasInversion ? [{ Field: 'pattern_inversion' }] : []]
            if (sql.startsWith('ALTER TABLE')) {
                alterCount++
                hasInversion = true
                for (const row of rows) row.pattern_inversion = null
                return
            }
            assert.equal(sql, 'UPDATE study_final_questionnaires SET pattern_inversion = pattern_reuse WHERE pattern_inversion IS NULL')
            for (const row of rows) {
                if (row.pattern_inversion === null) row.pattern_inversion = row.pattern_reuse
            }
        }
    }
    await createFinalQuestionnaireTable(mysql)
    assert.deepEqual(rows[0], { ...legacy, pattern_inversion: 2 })
    const newResponse = { pattern_reuse: 2, pattern_inversion: 5 }
    rows.push({ ...newResponse })
    await createFinalQuestionnaireTable(mysql)
    assert.equal(alterCount, 1)
    assert.deepEqual(rows, [{ ...legacy, pattern_inversion: 2 }, newResponse])
})

test('resuming a participant session preserves the original study start', async () => {
    const session = { participant_token: 'original-participant' }
    const mysql = {
        async execute(sql, values) {
            if (sql.startsWith('INSERT INTO study_participants')) {
                const update = sql.split('ON DUPLICATE KEY UPDATE')[1]
                assert.match(update, /last_seen_at = CURRENT_TIMESTAMP/)
                assert.doesNotMatch(update, /first_seen_at|participant_token/)
                return [{ affectedRows: 0 }]
            }
            assert.match(sql, /WHERE prolific_pid = \? AND study_id = \? AND session_id = \?/)
            assert.deepEqual(values, ['prolific', 'study', 'session'])
            return [[session]]
        }
    }
    const participant = await createParticipantSession(mysql, {
        participantToken: 'new-token', prolificPid: ' prolific ', studyId: 'study', sessionId: 'session'
    })
    assert.equal(participant.participant_token, 'original-participant')
})

test('total study time uses saved server timestamps and requires a completed questionnaire', async () => {
    let completed = false
    const mysql = {
        async execute(sql, values) {
            assert.match(sql, /TIMESTAMPDIFF\(SECOND, p\.first_seen_at, q\.submitted_at\)/)
            assert.match(sql, /JOIN study_final_questionnaires q ON q\.participant_token = p\.participant_token/)
            assert.deepEqual(values, ['participant'])
            return [completed ? [{ total_seconds: '1825' }] : []]
        }
    }
    await assert.rejects(getStudyCompletionSeconds(mysql, { participantToken: 'participant' }), /not been completed/)
    completed = true
    assert.equal(await getStudyCompletionSeconds(mysql, { participantToken: 'participant' }), 1825)
})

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
                    const fields = sql.match(/study_final_questionnaires \(([^)]+)\)/)[1].split(', ')
                    assert.deepEqual(Object.fromEntries(fields.map((field, index) => [field, values[index]])), {
                        participant_token: 'participant', ...questionnaire
                    })
                    assert.equal(sql.split('ON DUPLICATE KEY UPDATE')[1].trim(), 'participant_token = VALUES(participant_token)')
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
        const { pattern_inversion, ...legacyQuestionnaire } = questionnaire
        const invalid = await app.inject({ method: 'POST', url: '/final-questionnaire', headers, payload: legacyQuestionnaire })
        assert.equal(invalid.statusCode, 400)
        assert.equal(submitted, false)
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


test('Finish saves the questionnaire and navigates to the Prolific completion URL', async () => {
    const source = await readFile(new URL('../public/final-questionnaire/final-questionnaire.js', import.meta.url), 'utf8')
    const nodes = new Map()
    for (const id of ['final-questionnaire-form', 'questionnaire-fields', 'questionnaire-saving', 'questionnaire-saved', 'questionnaire-error']) {
        nodes.set(id, { hidden: true, disabled: false })
    }
    const form = nodes.get('final-questionnaire-form')
    let submit
    Object.assign(form, {
        action: '/final-questionnaire', method: 'post', reportValidity: () => true,
        addEventListener(event, handler) { assert.equal(event, 'submit'); submit = handler },
        querySelectorAll: () => Object.entries(questionnaire).filter(([, value]) => typeof value === 'number').map(([name, value]) => ({ name, value: String(value) }))
    })
    for (const code of ['CS6GOTW0', 'CIIULKB9']) {
        nodes.get('questionnaire-fields').disabled = false
        const completionUrl = 'https://app.prolific.com/submissions/complete?cc=' + code
        let destination
        let payload
        runInNewContext(source, {
            document: { getElementById: id => nodes.get(id) },
            FormData: class { [Symbol.iterator]() { return Object.entries(questionnaire)[Symbol.iterator]() } },
            async fetch(url, options) {
                assert.equal(url, '/final-questionnaire')
                payload = JSON.parse(options.body)
                return { ok: true, json: async () => ({ completionUrl }) }
            },
            window: { location: { replace(url) { destination = url } } }
        })
        await submit({ preventDefault() {} })
        assert.deepEqual(payload, questionnaire)
        assert.equal(destination, completionUrl)
        assert.equal(nodes.get('questionnaire-error').hidden, true)
    }
})
