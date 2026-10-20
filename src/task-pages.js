import { readFile } from 'node:fs/promises'

// Compose the shared layout on the server so the browser receives a complete
// page, with no extra requests or client-side markup generation.
export async function renderTaskPage(taskNumber) {
    if (!Number.isInteger(taskNumber) || taskNumber < 1 || taskNumber > 9) {
        throw new RangeError('Invalid task number')
    }
    const [layout, task] = await Promise.all([
        readFile(new URL('../public/tasks/shared/task-layout.html', import.meta.url), 'utf8'),
        readFile(new URL(`../public/tasks/task-${taskNumber}.html`, import.meta.url), 'utf8')
    ])
    const parts = task.match(/^(?<content>[\s\S]+?)\s*<template id="task-answers">(?<answers>[\s\S]*?)<\/template>\s*$/)
    const title = parts?.groups.content.match(/<h1 id="task-title">([\s\S]+?)<\/h1>/)?.[1].replace(/<[^>]+>/g, '').trim()
    if (!title) throw new Error(`Task ${taskNumber} is missing its title, prompt or answer template`)
    const slots = {
        'task-title': title,
        'task-number': String(taskNumber),
        'task-content': parts.groups.content.trim(),
        'task-answers': parts.groups.answers.trim()
    }
    return layout.replace(/\{\{(task-title|task-number|task-content|task-answers)\}\}/g, (_match, name) => slots[name])
}
