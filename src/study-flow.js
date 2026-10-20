export const studySteps = {
    'attention-1': { path: '/attention-test/group-1-question.html', next: '/introduction.html', answer: 2, prerequisites: [] },
    video: { path: '/introduction.html', next: '/comprehension-check/check-1.html', prerequisites: ['attention-1'] },
    'comprehension-1': { path: '/comprehension-check/check-1.html', next: '/comprehension-check/check-2.html', answer: 'touches-or-crosses', prerequisites: ['attention-1', 'video'] },
    'comprehension-2': { path: '/comprehension-check/check-2.html', next: '/tasks/task-1.html', answer: 7, prerequisites: ['attention-1', 'video', 'comprehension-1'] },
    'attention-2': { path: '/attention-test/intersects-question.html', next: '/tasks/task-4.html', answer: 'intersects', prerequisites: ['attention-1', 'video', 'comprehension-1', 'comprehension-2'] }
}

export function nextStudyPage({ nextTaskNumber, completedTaskNumbers, completedChecks }) {
    for (const key of ['attention-1', 'video', 'comprehension-1', 'comprehension-2']) {
        if (!completedChecks.includes(key)) return studySteps[key].path
    }
    if (completedTaskNumbers.includes(3) && !completedChecks.includes('attention-2')) return studySteps['attention-2'].path
    return nextTaskNumber ? `/tasks/task-${nextTaskNumber}.html` : '/final-questionnaire/final-questionnaire.html'
}
