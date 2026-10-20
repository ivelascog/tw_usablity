import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'

const moduleUrl = new URL('../src/environment.js', import.meta.url).href

function fixture(t, files) {
    const directory = mkdtempSync(join(tmpdir(), 'tw-env-'))
    t.after(() => {
        assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
        rmSync(directory, { recursive: true, force: true })
    })
    for (const [name, contents] of Object.entries(files)) writeFileSync(join(directory, name), contents)
    return directory
}

function run(directory, overrides = {}) {
    const env = { ...process.env, APP_RUNTIME: '', APP_ENV_FILE: '', ...overrides }
    delete env.TW_ENV_TEST
    if (Object.hasOwn(overrides, 'TW_ENV_TEST')) env.TW_ENV_TEST = overrides.TW_ENV_TEST
    return spawnSync(process.execPath, ['--input-type=module', '-e',
        `import ${JSON.stringify(moduleUrl)}; process.stdout.write(JSON.stringify({ value: process.env.TW_ENV_TEST ?? null }));`
    ], { cwd: directory, env, encoding: 'utf8' })
}

test('local loads its own configuration and preserves shell overrides', t => {
    const directory = fixture(t, {
        '.env.local': 'TW_ENV_TEST=local',
        '.env.docker': 'TW_ENV_TEST=docker',
        '.env': 'TW_ENV_TEST=legacy'
    })
    const local = run(directory)
    assert.equal(local.status, 0, local.stderr)
    assert.deepEqual(JSON.parse(local.stdout), { value: 'local' })
    const shell = run(directory, { TW_ENV_TEST: 'shell' })
    assert.equal(shell.status, 0, shell.stderr)
    assert.deepEqual(JSON.parse(shell.stdout), { value: 'shell' })
})

test('Docker only uses injected variables and never loads local files', t => {
    const directory = fixture(t, {
        '.env.local': 'TW_ENV_TEST=local',
        '.env': 'TW_ENV_TEST=legacy',
        '.env.local.example': 'TW_ENV_TEST=example'
    })
    for (const value of [undefined, 'docker']) {
        const result = run(directory, { APP_RUNTIME: 'docker', ...(value ? { TW_ENV_TEST: value } : {}) })
        assert.equal(result.status, 0, result.stderr)
        assert.deepEqual(JSON.parse(result.stdout), { value: value ?? null })
    }
})

test('an explicit file is loaded and a missing explicit file fails', t => {
    const directory = fixture(t, { '.env.custom': 'TW_ENV_TEST=custom', '.env.local': 'TW_ENV_TEST=local' })
    const result = run(directory, { APP_ENV_FILE: '.env.custom' })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout), { value: 'custom' })
    assert.notEqual(run(directory, { APP_ENV_FILE: '.env.missing' }).status, 0)
})

test('legacy local configuration and example files remain usable fallbacks', t => {
    for (const name of ['.env', '.env.local.example', '.env.example']) {
        const directory = fixture(t, { [name]: 'TW_ENV_TEST=fallback', '.env.docker': 'TW_ENV_TEST=docker' })
        const result = run(directory)
        assert.equal(result.status, 0, result.stderr)
        assert.deepEqual(JSON.parse(result.stdout), { value: 'fallback' })
    }
})
