import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import Fastify from 'fastify'
import routes from '../src/routes.js'

test('chapter VTT assets are served with their real titles and timings', async t => {
    const app = Fastify()
    await app.register(routes)
    t.after(() => app.close())
    for (const [file, count] of [['introduction-1080p.chapters.vtt', 8], ['additional-video.chapters.vtt', 4]]) {
        const response = await app.inject(`/media/${file}`)
        assert.equal(response.statusCode, 200)
        assert.match(response.headers['content-type'], /text\/vtt/)
        assert.equal(response.body, await readFile(new URL(`../public/media/${file}`, import.meta.url), 'utf8'))
        assert.equal([...response.body.matchAll(/ --> /g)].length, count)
    }
})

test('chapter menu loads native cues, follows playback and seeks without changing pause state', async () => {
    class Element {
        children = []
        listeners = {}
        attributes = {}
        addEventListener(name, callback) { this.listeners[name] = callback }
        append(...children) { this.children.push(...children) }
        replaceChildren(...children) { this.children = children }
        get firstElementChild() { return this.children[0] }
        setAttribute(key, value) { this.attributes[key] = value }
        removeAttribute(key) { delete this.attributes[key] }
        focus() { this.focused = true }
    }
    const track = new Element()
    track.track = { cues: [
        { startTime: 0, endTime: 26.292, text: 'Welcome and screen layout' },
        { startTime: 26.292, endTime: 47.458, text: 'Reading the chart' },
        { startTime: 200, endTime: 250, text: 'Out of range' }
    ] }
    const video = new Element()
    Object.assign(video, { readyState: 0, duration: NaN, currentTime: 0, paused: true, querySelector: () => track })
    const navigation = new Element()
    const document = new Element()
    document.querySelector = selector => selector === 'video' ? video : navigation
    document.createElement = () => new Element()
    runInNewContext(await readFile(new URL('../public/video-chapters.js', import.meta.url), 'utf8'), { document })
    assert.equal(track.track.mode, 'hidden')
    track.listeners.load()
    const menu = navigation.children[0]
    const [summary, list] = menu.children
    const buttons = list.children.map(item => item.firstElementChild)
    assert.equal(navigation.hidden, false)
    assert.equal(buttons[0].disabled, true)
    Object.assign(video, { readyState: 1, duration: 100 })
    video.listeners.loadedmetadata()
    assert.equal(buttons[0].attributes['aria-current'], 'true')
    assert.equal(buttons[2].disabled, true)
    menu.open = true
    buttons[1].listeners.click()
    assert.equal(video.currentTime, 26.292)
    assert.equal(video.paused, true)
    assert.equal(menu.open, false)
    assert.equal(summary.focused, true)
    assert.equal(summary.textContent, 'Chapters · Reading the chart')
    assert.equal(buttons[1].attributes['aria-current'], 'true')
    video.currentTime = 5
    video.listeners.timeupdate()
    assert.equal(buttons[1].attributes['aria-current'], undefined)
    assert.equal(buttons[0].attributes['aria-current'], 'true')
    menu.open = true
    menu.listeners.keydown({ key: 'Escape' })
    assert.equal(menu.open, false)
})
