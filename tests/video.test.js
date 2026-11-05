import assert from 'node:assert/strict'
import { readFile, open, stat } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import Fastify from 'fastify'
import { sendIntroductionVideo } from '../src/video.js'

const path = new URL('../public/media/introduction-1080p.mp4', import.meta.url)

test('local video supports metadata, partial downloads and seeking', async t => {
    const app = Fastify()
    app.get('/media/introduction-1080p.mp4', sendIntroductionVideo)
    t.after(() => app.close())
    const { size } = await stat(path)
    const head = await app.inject({ method: 'HEAD', url: '/media/introduction-1080p.mp4' })
    assert.equal(head.statusCode, 200)
    assert.equal(head.headers['content-type'], 'video/mp4')
    assert.equal(Number(head.headers['content-length']), size)
    assert.equal(head.headers['accept-ranges'], 'bytes')
    assert.equal(head.body, '')
    const file = await open(path)
    t.after(() => file.close())
    for (const [range, start, end] of [
        ['bytes=0-31', 0, 31], ['bytes=1024-2047', 1024, 2047],
        ['bytes=-32', size - 32, size - 1],
        [`bytes=${size - 16}-`, size - 16, size - 1],
        [`bytes=${size - 16}-${size + 20}`, size - 16, size - 1]
    ]) {
        const response = await app.inject({ url: '/media/introduction-1080p.mp4', headers: { range } })
        assert.equal(response.statusCode, 206)
        assert.equal(response.headers['content-range'], `bytes ${start}-${end}/${size}`)
        const expected = Buffer.alloc(end - start + 1)
        await file.read(expected, 0, expected.length, start)
        assert.deepEqual(response.rawPayload, expected)
    }
    for (const range of [`bytes=${size}-`, 'bytes=10-5', 'bytes=-0', 'bytes=-', 'bytes=0-1,3-4']) {
        const response = await app.inject({ url: '/media/introduction-1080p.mp4', headers: { range } })
        assert.equal(response.statusCode, 416)
        assert.equal(response.headers['content-range'], `bytes */${size}`)
    }
})

test('finishing the local video enables continuation and saves the study step', async () => {
    const html = await readFile(new URL('../public/introduction.html', import.meta.url), 'utf8')
    assert.match(html, /<video[\s\S]*?src="\/media\/introduction-1080p\.mp4"/)
    assert.doesNotMatch(html, /youtube|YT\.Player/)
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    const listeners = {}
    const attributes = { 'aria-disabled': 'true' }
    const button = {
        dataset: { href: '/comprehension-check/check-1.html' },
        addEventListener: (event, handler) => { listeners[event] = handler },
        setAttribute: (key, value) => { attributes[key] = value },
        getAttribute: key => attributes[key]
    }
    const video = { addEventListener: (event, handler) => { listeners[event] = handler } }
    const error = { hidden: true }
    let destination
    let saved = false
    runInNewContext(scripts.at(-1)[1], {
        document: { getElementById: id => ({ 'start-task': button, 'introduction-video': video, 'video-error': error })[id] },
        window: { location: { search: '?study=example', assign: url => { destination = url } } },
        console,
        async fetch(url, options) {
            if (url === '/study-config') return { ok: true, json: async () => ({ debugMode: false }) }
            assert.equal(url, '/study-checks/video')
            assert.equal(options.method, 'POST')
            saved = true
            return { ok: true, json: async () => ({ nextUrl: '/comprehension-check/check-1.html' }) }
        }
    })
    await listeners.click({ preventDefault() {} })
    assert.equal(saved, false)
    assert.equal(attributes['aria-disabled'], 'true')
    listeners.ended()
    assert.equal(attributes['aria-disabled'], 'false')
    await listeners.click({ preventDefault() {} })
    assert.equal(saved, true)
    assert.equal(destination, '/comprehension-check/check-1.html?study=example')
})
