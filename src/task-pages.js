import { readFile } from 'node:fs/promises'

// Compose the shared layout on the server so the browser receives a complete
// page, with no extra requests or client-side markup generation.
export async function renderTaskPage(taskNumber, part = 1) {
    if (!Number.isInteger(taskNumber) || taskNumber < 1 || taskNumber > 9) {
        throw new RangeError('Invalid task number')
    }
    const splitTask = taskNumber >= 7
    if (part !== 1 && !(splitTask && part === 2)) throw new RangeError('Invalid task part')
    const [layout, task] = await Promise.all([
        readFile(new URL('../public/tasks/shared/task-layout.html', import.meta.url), 'utf8'),
        readFile(new URL(`../public/tasks/task-${taskNumber}${part === 2 ? '-part-2' : ''}.html`, import.meta.url), 'utf8')
    ])
    const parts = task.match(/^(?<content>[\s\S]+?)\s*<template id="task-answers">(?<answers>[\s\S]*?)<\/template>\s*$/)
    const title = parts?.groups.content.match(/<h1 id="task-title">([\s\S]+?)<\/h1>/)?.[1].replace(/<[^>]+>/g, '').trim()
    if (!title) throw new Error(`Task ${taskNumber} is missing its title, prompt or answer template`)
    let previousInstructions = ''
    if (part === 2) {
        const firstPart = await readFile(new URL(`../public/tasks/task-${taskNumber}.html`, import.meta.url), 'utf8')
        const firstPrompt = firstPart.match(/<div id="task-prompt">([\s\S]*?)<\/div>/)?.[1]
        if (!firstPrompt) throw new Error(`Task ${taskNumber} is missing its first-part prompt`)
        const label = taskNumber === 7 ? 'Part 1 · 2023' : 'Part 1 · Part A'
        previousInstructions = `<details class="previous-task-part">
                <summary>Previous part: ${label} — instructions for reference</summary>
                <div class="previous-task-prompt">${firstPrompt}</div>
            </details>`
    }
    const slots = {
        'task-title': title,
        'task-number': String(taskNumber),
        'task-part': splitTask ? String(part) : '0',
        'task-content': part === 2
            ? parts.groups.content.trim().replace('<p class="task-part">', `${previousInstructions}\n<p class="task-part">`)
            : parts.groups.content.trim(),
        'task-answers': parts.groups.answers.trim()
    }
    return layout.replace(/\{\{(task-title|task-number|task-part|task-content|task-answers)\}\}/g, (_match, name) => slots[name])
}
