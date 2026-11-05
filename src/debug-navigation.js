export const debugPages = [
    ['Consent', '/informed-consent/informed-consent.html'],
    ['Instructions', '/instructions.html'],
    ['Attention check 1', '/attention-test/group-1-question.html'],
    ['Introduction video', '/introduction.html'],
    ['Comprehension check 1', '/comprehension-check/check-1.html'],
    ['Comprehension check 2', '/comprehension-check/check-2.html'],
    ...Array.from({ length: 3 }, (_, i) => [`Task ${i + 1}`, `/tasks/task-${i + 1}.html`]),
    ['Attention check 2', '/attention-test/intersects-question.html'],
    ...Array.from({ length: 2 }, (_, i) => [`Task ${i + 4}`, `/tasks/task-${i + 4}.html`]),
    ['Additional video', '/additional-video.html'],
    ...Array.from({ length: 4 }, (_, i) => [`Task ${i + 6}`, `/tasks/task-${i + 6}.html`]),
    ['Final questionnaire', '/final-questionnaire/final-questionnaire.html'],
    ['Reference guide', '/cheat-sheet.html']
]

function escapeAttribute(value) {
    return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function addDebugNavigation(html, requestUrl) {
    const current = new URL(requestUrl, 'http://localhost')
    const links = debugPages.map(([label, path]) =>
        `<a href="${escapeAttribute(path + current.search)}"${current.pathname === path ? ' aria-current="page"' : ''}>${label}</a>`
    ).join('')
    const navigation = `<nav class="study-debug-navigation" aria-label="Debug study navigation"><strong>Debug mode</strong><div class="study-debug-links">${links}</div></nav>`
    return html.replace(/<head\b[^>]*>/i, match => match + '<script>window.studyDebugMode = true;</script>')
        .replace('</head>', '<link rel="stylesheet" href="/debug-navigation.css"></head>')
        .replace(/<body\b[^>]*>/i, match => match + navigation)
}
