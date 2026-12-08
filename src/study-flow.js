export const studySteps = {
    video: { path: '/introduction.html', next: '/comprehension-check/check-1.html', prerequisites: [] },
    'comprehension-1': { path: '/comprehension-check/check-1.html', next: '/comprehension-check/check-2.html', answer: 'touches-or-crosses', maxAttempts: 2, prerequisites: ['video'] },
    'comprehension-2': { path: '/comprehension-check/check-2.html', next: '/attention-test/group-1-question.html', answer: 7, maxAttempts: 2, prerequisites: ['video', 'comprehension-1'] },
    'attention-1': { path: '/attention-test/group-1-question.html', next: '/tasks/task-1.html', answer: 'compare-selections', maxAttempts: 2, prerequisites: ['video', 'comprehension-1', 'comprehension-2'] },
    'video-2': { path: '/additional-video.html', next: '/attention-test/intersects-question.html', afterTask: 5, prerequisites: ['attention-1', 'video', 'comprehension-1', 'comprehension-2'] },
    'attention-2': { path: '/attention-test/intersects-question.html', next: '/tasks/task-6.html', answer: 'intersects', maxAttempts: 2, afterTask: 5, prerequisites: ['attention-1', 'video', 'comprehension-1', 'comprehension-2', 'video-2'] }
}

export function canAccessStudyStep(step, progress) {
    return (!step.afterTask || progress.completedTaskNumbers.includes(step.afterTask)) &&
        step.prerequisites.every(key => progress.completedChecks.includes(key))
}

export function nextStudyPage({ nextTaskNumber, completedTaskNumbers, completedChecks }) {
    for (const key of ['video', 'comprehension-1', 'comprehension-2', 'attention-1']) {
        if (!completedChecks.includes(key)) return studySteps[key].path
    }
    if (completedTaskNumbers.includes(5)) {
        const pastCheckpoint = completedTaskNumbers.includes(6) && completedChecks.includes('attention-2')
        if (!pastCheckpoint && !completedChecks.includes('video-2')) return studySteps['video-2'].path
        if (!completedChecks.includes('attention-2')) return studySteps['attention-2'].path
    }
    return nextTaskNumber ? `/tasks/task-${nextTaskNumber}.html` : '/final-questionnaire/final-questionnaire.html'
}
