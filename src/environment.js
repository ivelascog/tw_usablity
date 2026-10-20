import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnvFile } from 'node:process'

export function loadEnvironment(directory = process.cwd()) {
    // Explicit shell/container variables take precedence over file values.
    if (process.env.APP_ENV_FILE) {
        const path = resolve(directory, process.env.APP_ENV_FILE)
        loadEnvFile(path)
        return path
    }
    // Compose injects its own environment; never load local defaults in Docker.
    if (process.env.APP_RUNTIME === 'docker') return null
    for (const name of ['.env.local', '.env', '.env.local.example', '.env.example']) {
        const path = resolve(directory, name)
        if (existsSync(path)) {
            loadEnvFile(path)
            return path
        }
    }
    return null
}

loadEnvironment()
