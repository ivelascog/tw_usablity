import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
process.env.STUDY_DEBUG_MODE = 'false'
const { default: routes } = await import('../src/routes.js')

const demographics = {
    age: 32,
    gender: 'Woman',
    education: "Master's degree",
    computer_science: 'Intermediate',
    visualization_familiarity: 'Limited familiarity'
}

async function setup(t) {
    let consent = true
    let stored = null
    const writes = []
    const app = Fastify()
    app.decorate('mysql', {
        async execute(sql, values) {
            if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
            if (sql.includes('FROM study_consents')) return [[{ decision: consent ? 'accepted' : 'declined' }]]
            if (sql.includes('FROM study_demographics')) return [stored ? [stored] : []]
            if (sql.startsWith('INSERT INTO study_demographics')) {
                writes.push({ sql, values })
                stored = Object.fromEntries(['age', 'gender', 'education', 'computer_science', 'visualization_familiarity'].map((field, index) => [field, values[index + 1]]))
                return [{ affectedRows: 1 }]
            }
            throw new Error(`Unexpected query: ${sql}`)
        }
    })
    await app.register(routes)
    t.after(() => app.close())
    const request = (method, payload, cookie = 'study_participant_id=participant') => app.inject({
        method, url: '/demographics', payload, headers: { cookie }
    })
    return { app, request, writes, withdraw: () => { consent = false } }
}

test('demographics are saved against the consented session, restored and editable', async t => {
    const { app, request, writes } = await setup(t)
    assert.deepEqual((await request('GET')).json(), { demographics: null })
    assert.equal((await request('POST', demographics)).statusCode, 204)
    assert.deepEqual(writes[0].values, ['participant', ...Object.values(demographics)])
    assert.match(writes[0].sql, /ON DUPLICATE KEY UPDATE/)
    const restored = await request('GET')
    assert.equal(restored.headers['cache-control'], 'no-store')
    assert.deepEqual(restored.json(), { demographics })
    assert.equal((await request('POST', { ...demographics, age: 33 })).statusCode, 204)
    assert.equal((await request('GET')).json().demographics.age, 33)
    const page = await app.inject({ url: '/instructions.html', headers: { cookie: 'study_participant_id=participant' } })
    assert.match(page.body, /form="demographics-form"/)
    assert.equal((await app.inject('/participant-instructions.js')).statusCode, 200)
})

test('invalid demographic data cannot be saved', async t => {
    const { request, writes } = await setup(t)
    for (const payload of [null, {}, ...[
        { age: 0 }, { age: 151 }, { age: 1.5 }, { age: '32' },
        { gender: ' ' }, { gender: 'x'.repeat(101) }, { education: 'Unknown' },
        { computer_science: 'Unknown' }, { visualization_familiarity: 'Unknown' }
    ].map(invalid => ({ ...demographics, ...invalid }))]) {
        const response = await request('POST', payload)
        assert.equal(response.statusCode, 400)
    }
    assert.equal(writes.length, 0)
})

test('demographic reads and writes require active informed consent', async t => {
    const { request, writes, withdraw } = await setup(t)
    assert.equal((await request('GET', undefined, '')).statusCode, 401)
    assert.equal((await request('POST', demographics, '')).statusCode, 401)
    withdraw()
    assert.equal((await request('GET')).statusCode, 401)
    assert.equal((await request('POST', demographics)).statusCode, 401)
    assert.equal(writes.length, 0)
})
