import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'
import Fastify from 'fastify'
import routes from '../src/routes.js'

async function filesIn(directory) {
    const entries = await readdir(directory, { withFileTypes: true })
    const files = await Promise.all(entries.map(entry => {
        const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory)
        return entry.isDirectory() ? filesIn(url) : [url]
    }))
    return files.flat()
}

test('page CSS and its transitive imports are served by the application', async t => {
    const app = Fastify()
    await app.register(routes)
    t.after(() => app.close())
    const seen = new Set()
    async function check(url) {
        if (seen.has(url.pathname)) return
        seen.add(url.pathname)
        const response = await app.inject(url.pathname)
        assert.equal(response.statusCode, 200, url.pathname)
        assert.match(response.headers['content-type'], /text\/css/, url.pathname)
        for (const [, relative] of response.body.matchAll(/@import\s+url\(["']?([^"')]+)["']?\)/g)) {
            await check(new URL(relative, url))
        }
    }
    for (const file of await filesIn(new URL('../public/', import.meta.url))) {
        if (file.pathname.endsWith('.css')) {
            await check(new URL(file.pathname.split('/public/')[1], 'http://localhost/'))
        }
    }
})

test('HTML pages use external stylesheets, including local recording pages', async () => {
    for (const folder of ['public', 'standalone']) {
        for (const file of await filesIn(new URL(`../${folder}/`, import.meta.url))) {
            if (!file.pathname.endsWith('.html')) continue
            const html = await readFile(file, 'utf8')
            assert.doesNotMatch(html, /<style\b|\sstyle\s*=/i, file.pathname)
            if (folder !== 'standalone') continue
            for (const [, href] of html.matchAll(/<link\b[^>]*href="([^"]+\.css)"/g)) {
                await readFile(new URL(href, file), 'utf8')
            }
            assert.match(html, /href="\.\.\/public\/tasks\/task-page\.css"/, file.pathname)
        }
    }
})
