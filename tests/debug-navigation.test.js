import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { runInNewContext } from 'node:vm'
import { addDebugNavigation, debugPages } from '../src/debug-navigation.js'

test('debug navigation covers every study page and escapes query parameters', () => {
    assert.equal(debugPages.length, 19)
    assert.equal(new Set(debugPages.map(([, path]) => path)).size, 19)
    const attentionIndex = debugPages.findIndex(([label]) => label === 'Attention check 1')
    assert.equal(debugPages[attentionIndex - 1][0], 'Comprehension check 2')
    assert.equal(debugPages[attentionIndex + 1][0], 'Task 1')
    const videoIndex = debugPages.findIndex(([, path]) => path === '/additional-video.html')
    assert.equal(debugPages[videoIndex - 1][0], 'Task 5')
    assert.equal(debugPages[videoIndex + 1][0], 'Attention check 2')
    assert.equal(debugPages[videoIndex + 2][0], 'Task 6')
    const html = addDebugNavigation('<html><head></head><body class="page"></body></html>', '/instructions.html?PROLIFIC_PID=participant&STUDY_ID=study')
    for (const [, path] of debugPages) assert.ok(html.includes(`href="${path}?PROLIFIC_PID=participant&amp;STUDY_ID=study"`))
    assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1)
    assert.match(html, /href="\/instructions\.html[^"]+" aria-current="page"/)
    assert.match(html, /<body class="page"><nav/)
})

test('all debug pages render the shared navigation; production pages omit it', async t => {
    for (const debugMode of [true, false]) {
        process.env.STUDY_DEBUG_MODE = String(debugMode)
        const { default: routes } = await import(`../src/routes.js?debug-navigation=${debugMode}`)
        const app = Fastify()
        app.decorate('mysql', {
            async execute(sql, values) {
                if (sql.startsWith('INSERT INTO study_participants')) return [{ affectedRows: 1 }]
                if (sql.startsWith('INSERT INTO study_checks') || sql.startsWith('INSERT INTO study_consents')) return [{ affectedRows: 1 }]
                if (sql.includes('FROM study_participants')) return [[{ participant_token: 'participant' }]]
                if (sql.includes('FROM study_consents')) return [[{ decision: 'accepted' }]]
                if (sql.includes('FROM study_checks') && values[1] === 'attention-1') return [[{ is_correct: 0 }]]
                if (sql.includes('SELECT task_number') || sql.includes('FROM study_final_questionnaires') || sql.includes('FROM study_checks')) return [[]]
                throw new Error(`Unexpected query: ${sql}`)
            }
        })
        await app.register(routes)
        t.after(() => app.close())
        const pages = debugMode ? debugPages : [debugPages[0], debugPages[1], debugPages.at(-1)]
        for (const [, path] of pages) {
            const result = await app.inject({ url: `${path}?PROLIFIC_PID=participant&STUDY_ID=study`, headers: { cookie: 'study_participant_id=participant' } })
            assert.equal(result.statusCode, 200, path)
            if (debugMode) {
                assert.equal([...result.body.matchAll(/aria-label="Debug study navigation"/g)].length, 1, path)
                assert.match(result.body, /href="\/debug-navigation\.css"/)
                for (const [, destination] of debugPages) assert.ok(result.body.includes(`href="${destination}?PROLIFIC_PID=participant&amp;STUDY_ID=study"`), destination)
            } else {
                assert.doesNotMatch(result.body, /study-debug-navigation|debug-navigation\.css/)
            }
        }
        assert.equal((await app.inject('/debug-navigation.css')).statusCode, 200)
        if (!debugMode) {
            assert.equal((await app.inject('/additional-video.html')).headers.location, '/informed-consent/informed-consent.html')
            const video = await app.inject({ url: '/media/additional-video.mp4', headers: { range: 'bytes=0-15' } })
            assert.equal(video.statusCode, 206)
        } else {
            const videoPage = await app.inject('/additional-video.html')
            assert.match(videoPage.body, /src="\/media\/additional-video\.mp4"/)
            assert.match(videoPage.body, /fetch\('\/study-checks\/video-2'/)
        }
        if (debugMode) {
            for (const cookie of [undefined, 'study_participant_id=participant']) {
                for (const [, path] of debugPages) {
                    const result = await app.inject({ url: path, headers: cookie ? { cookie } : {} })
                    assert.equal(result.statusCode, 200, path)
                    if (!cookie) assert.match(result.headers['set-cookie'], /study_participant_id=participant/)
                    assert.match(result.body, /<head>\s*<script>window.studyDebugMode = true;<\/script>/)
                    // Run the device guards on an incompatible device; debug must stay local.
                    if (['/informed-consent/informed-consent.html', '/instructions.html', '/introduction.html', '/cheat-sheet.html'].includes(path)) {
                        const window = { location: { replace: () => assert.fail('Debug device check redirected') } }
                        const context = { window, navigator: { userAgent: 'iPhone Mobile Safari/604.1' } }
                        const scripts = [...result.body.matchAll(/<script>([\s\S]*?)<\/script>/g)]
                        runInNewContext(scripts[0][1], context)
                        runInNewContext(scripts[1][1], context)
                    }
                }
            }
            for (const [key, answer, result] of [
                ['attention-1', 0, { correct: false, failed: true, attemptsRemaining: 0, nextUrl: '/tasks/task-1.html', debugMode: true }],
                ['video-2', null, { nextUrl: '/attention-test/intersects-question.html' }]
            ]) {
                const response = await app.inject({ method: 'POST', url: `/study-checks/${key}`, payload: { answer, attempt: 1 } })
                assert.equal(response.statusCode, 200)
                assert.deepEqual(response.json(), result)
            }
            const consentPage = await app.inject('/informed-consent/informed-consent.html')
            const version = consentPage.body.match(/data-version="([a-f0-9]{64})"/)[1]
            const decline = await app.inject({ method: 'POST', url: '/informed-consent', payload: { decision: 'declined', version, confirmations: [] } })
            assert.equal(decline.statusCode, 200)
            assert.deepEqual(decline.json(), { accepted: false, completionUrl: null })
        }
    }
})
