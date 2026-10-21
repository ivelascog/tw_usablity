import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../public/reference-guide.js', import.meta.url), 'utf8')

function mountGuide({ hidden = false, open = true } = {}) {
    let fetches = 0
    let toggle
    const classes = new Set()
    const content = { replaceChildren(...children) { this.children = children } }
    const guide = {
        open,
        closest: () => hidden ? {} : null,
        querySelector: () => content,
        addEventListener(event, listener) { toggle = listener }
    }
    runInNewContext(source, {
        document: {
            querySelector: () => guide,
            body: { classList: { toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name) } } }
        },
        async fetch() {
            fetches++
            return { ok: true, text: async () => '<main class="cheat-sheet">Guide</main>' }
        },
        DOMParser: class {
            parseFromString() {
                return { querySelector: () => ({ querySelector: () => null, childNodes: ['Guide'] }) }
            }
        }
    })
    return { guide, content, classes, toggle: () => toggle(), fetches: () => fetches }
}

test('an initially open reference guide loads without waiting for a toggle event', async () => {
    const page = mountGuide()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.fetches(), 1)
    assert.deepEqual(page.content.children, ['Guide'])
    assert.ok(page.classes.has('reference-guide-open'))
    await page.toggle()
    assert.equal(page.fetches(), 1)
})

test('a hidden closed guide loads when opened and ignores overlapping toggle events', async () => {
    const page = mountGuide({ hidden: true, open: false })
    assert.equal(page.fetches(), 0)
    page.guide.open = true
    await Promise.all([page.toggle(), page.toggle()])
    assert.equal(page.fetches(), 1)
    assert.deepEqual(page.content.children, ['Guide'])
    page.guide.open = false
    await page.toggle()
    assert.equal(page.classes.has('reference-guide-open'), false)
})
