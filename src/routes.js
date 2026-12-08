import { addTaskInteraction, addTaskInteractions, completeTaskAttempt, createParticipantSession, findParticipantSession, getStudyTaskProgress, getTaskAnswer, saveTaskAnswer, saveFinalQuestionnaire, hasStudyConsent, saveStudyConsent, saveStudyCheck, getDemographics, saveDemographics } from './database.js'
import { canAccessStudyStep, studySteps } from './study-flow.js'
import { finalQuestionnaireRatingFields, getStudyCompletionSeconds } from './database.js'
import { finalizeStudyCheck, getStudyCheckAttempts, getStudyCheckOutcome, saveStudyCheckAttempt } from './database.js'
import { renderTaskPage } from './task-pages.js'
import { addDebugNavigation } from './debug-navigation.js'
import { sendIntroductionVideo, sendAdditionalVideo } from './video.js'
import { readFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'

const STUDY_DEBUG_MODE = process.env.STUDY_DEBUG_MODE === 'true'
const TIME_WIDGET_SCRIPT_URL = process.env.TIME_WIDGET_SCRIPT_URL || 'https://cdn.jsdelivr.net/npm/time-widget@latest/dist/TimeWidget.min.js'
const MAX_TASK_ANSWER = 4294967295
function studyCheckResult(attempts, step, outcome = null) {
    const correct = outcome ?? attempts.some(row => Boolean(row.is_correct))
    const failed = !correct && (outcome === false || attempts.length === step.maxAttempts)
    const nextUrl = correct || (failed && STUDY_DEBUG_MODE) ? step.next
        : failed ? 'https://app.prolific.com/submissions/complete?cc=C1GWXOOU' : null
    return {
        correct, failed, attemptsRemaining: correct || failed ? 0 : step.maxAttempts - attempts.length,
        nextUrl, debugMode: STUDY_DEBUG_MODE
    }
}
async function studyCompletionUrl(mysqlClient, participant) {
    const seconds = await getStudyCompletionSeconds(mysqlClient, participant)
    const code = seconds < 20 * 60 ? 'CS6GOTW0' : 'CIIULKB9'
    return `https://app.prolific.com/submissions/complete?cc=${code}`
}
const consentDocument = (await readFile(new URL('../public/informed-consent/participant-information.txt', import.meta.url), 'utf8')).replaceAll('\r\n', '\n')
const CONSENT_VERSION = createHash('sha256').update(consentDocument).digest('hex')

function consentUrl(request) {
    return `/informed-consent/informed-consent.html${new URL(request.url, 'http://localhost').search}`
}

function setParticipantCookie(reply, request, token) {
    const secure = request.protocol === 'https' ? '; Secure' : ''
    reply.header('Set-Cookie', `study_participant_id=${encodeURIComponent(token)}; Path=/${secure}; HttpOnly; SameSite=Lax; Max-Age=${token ? 2592000 : 0}`)
}

function isTrackingValue(value) {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= 191 && !value.includes('{{') && !value.includes('}}')
}

function participantFrom(body) {
    const prolificPid = body?.prolificPid ?? body?.PROLIFIC_PID
    const studyId = body?.studyId ?? body?.STUDY_ID
    const sessionId = body?.sessionId ?? body?.SESSION_ID
    return [prolificPid, studyId, sessionId].every(isTrackingValue) ? { prolificPid, studyId, sessionId } : null
}

function taskNumberOrNull(value) {
    const taskNumber = Number(value)
    return Number.isInteger(taskNumber) && taskNumber >= 1 && taskNumber <= 9 ? taskNumber : null
}

function cookieValue(cookieHeader, name) {
    const prefix = `${name}=`
    const cookie = cookieHeader?.split(';').map(value => value.trim()).find(value => value.startsWith(prefix))
    return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null
}

async function participantFromSession(fastify, request) {
    const participantToken = cookieValue(request.headers.cookie, 'study_participant_id')
    const participant = participantToken ? await findParticipantSession(fastify.mysql, participantToken) : null
    if (!participant || (!STUDY_DEBUG_MODE && !await hasStudyConsent(fastify.mysql, participant))) return null
    return participant
}

async function sendAsset(reply, file, type) {
    reply.type(type)
    return reply.send(await readFile(new URL(file, import.meta.url)))
}

function isValidTaskAnswers(answers, taskNumber) {
    const validCount = value => Number.isInteger(value) && value >= 0 && value <= MAX_TASK_ANSWER
    const groupChoices = ['Interior Stations', 'Coastal Stations', 'Both categories have the same number of stations']
    if (taskNumber === 6) return Array.isArray(answers) && answers.length === 3 &&
        ['Group 1', 'Group 2', 'Both groups have the same number of stations'].includes(answers[0]) &&
        answers.slice(1).every(validCount)
    const expectedAnswers = taskNumber >= 6 ? 2 : 1
    return Array.isArray(answers) && answers.length === expectedAnswers &&
        answers.every(taskNumber === 9 ? value => groupChoices.includes(value) : validCount)
}

function isValidTaskResponse(response, taskNumber) {
    return isValidTaskAnswers(response?.answers, taskNumber) &&
        (taskNumber === 9 ? response.answer === null : response.answer === response.answers[0]) &&
        typeof response.comments === 'string' && response.comments.length <= 5000 &&
        Number.isInteger(response.difficulty) && response.difficulty >= 1 && response.difficulty <= 5 &&
        (response.believesCorrect == null || typeof response.believesCorrect === 'boolean') &&
        (response.confidence == null || (Number.isInteger(response.confidence) && response.confidence >= 1 && response.confidence <= 5))
}

async function routes(fastify) {
    fastify.get('/media/introduction-1080p.mp4', sendIntroductionVideo)
    fastify.get('/media/additional-video.mp4', sendAdditionalVideo)
    fastify.addHook('onRequest', async (request, reply) => {
        const path = new URL(request.url, 'http://localhost').pathname
        const needsSession = path.endsWith('.html') || path === '/' || path === '/participants' ||
            path === '/demographics' || path === '/informed-consent' || path === '/final-questionnaire' ||
            path.startsWith('/study-checks/') || path.startsWith('/study-tasks/')
        if (!STUDY_DEBUG_MODE || !needsSession) return
        const token = cookieValue(request.headers.cookie, 'study_participant_id')
        if (token && await findParticipantSession(fastify.mysql, token)) return
        const debugId = `debug:${randomUUID()}`
        const session = await createParticipantSession(fastify.mysql, {
            participantToken: randomUUID(), prolificPid: debugId, studyId: 'debug', sessionId: debugId
        })
        setParticipantCookie(reply, request, session.participant_token)
        const otherCookies = request.headers.cookie?.split(';').map(value => value.trim())
            .filter(value => !value.startsWith('study_participant_id=')) ?? []
        request.headers.cookie = [...otherCookies, `study_participant_id=${session.participant_token}`].join('; ')
    })
    fastify.addHook('onSend', async (request, reply, payload) => {
        if (STUDY_DEBUG_MODE && reply.getHeader('content-type')?.startsWith('text/html') &&
            (typeof payload === 'string' || Buffer.isBuffer(payload))) {
            return addDebugNavigation(payload.toString(), request.url)
        }
        return payload
    })
    fastify.get('/debug-navigation.css', async (_request, reply) =>
        sendAsset(reply, '../public/debug-navigation.css', 'text/css; charset=utf-8'))
    fastify.get('/participant-instructions.js', async (_request, reply) =>
        sendAsset(reply, '../public/participant-instructions.js', 'application/javascript; charset=utf-8'))
    fastify.get('/demographics', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.code(401).send({ error: 'Informed consent is required.' })
        reply.header('Cache-Control', 'no-store')
        return { demographics: await getDemographics(fastify.mysql, participant) }
    })
    fastify.post('/demographics', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.code(401).send({ error: 'Informed consent is required.' })
        const demographics = request.body
        const education = ['Primary education', 'Secondary education', 'Vocational training', "Bachelor's degree", "Master's degree", 'Doctoral degree (PhD)', 'Other']
        const knowledge = ['None', 'Basic', 'Intermediate', 'Advanced', 'Expert']
        const familiarity = ['No familiarity', 'Limited familiarity', 'Moderate familiarity', 'High familiarity', 'Expert familiarity']
        if (!demographics || !Number.isInteger(demographics.age) || demographics.age < 1 || demographics.age > 150 ||
            typeof demographics.gender !== 'string' || !demographics.gender.trim() || demographics.gender.length > 100 ||
            !education.includes(demographics.education) || !knowledge.includes(demographics.computer_science) ||
            !familiarity.includes(demographics.visualization_familiarity)) {
            return reply.code(400).send({ error: 'Please complete all demographic fields.' })
        }
        await saveDemographics(fastify.mysql, participant, { ...demographics, gender: demographics.gender.trim() })
        return reply.code(204).send()
    })
    fastify.get('/study-checks/:key', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const key = request.params.key
        const step = Object.hasOwn(studySteps, key) ? studySteps[key] : null
        if (!participant || !step?.maxAttempts) {
            return reply.code(400).send({ error: 'Invalid study check' })
        }
        reply.header('Cache-Control', 'no-store')
        const isAttentionCheck = key.startsWith('attention-')
        if (isAttentionCheck) {
            const progress = await getStudyTaskProgress(fastify.mysql, participant)
            if (!STUDY_DEBUG_MODE && !canAccessStudyStep(step, progress)) {
                return reply.code(409).send({ error: 'Complete the preceding study steps first.' })
            }
            const outcome = await getStudyCheckOutcome(fastify.mysql, participant, key)
            if (outcome !== null) return studyCheckResult([], step, outcome)
        }
        const attempts = await getStudyCheckAttempts(fastify.mysql, participant, key, step.maxAttempts)
        if (isAttentionCheck) {
            // Recover if the last submission saved its attempt but failed to finalize it.
            await finalizeStudyCheck(fastify.mysql, participant, key, step.maxAttempts, attempts)
        }
        return studyCheckResult(attempts, step)
    })
    fastify.post('/study-checks/:key', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const key = request.params.key
        const step = Object.hasOwn(studySteps, key) ? studySteps[key] : null
        const answer = request.body?.answer ?? null
        // Numeric choices support participants who already opened the previous attention check.
        const validAnswer = key === 'attention-1' ? [
            'combine-across-groups', 'compare-selections', 'one-timebox-per-group', 'only-color-stations', 0, 1, 2, 3
        ].includes(answer)
            : key === 'attention-2' ? ['and', 'or', 'intersects', 'contains'].includes(answer)
                : key === 'comprehension-1' ? ['all-stations', 'whole-period', 'touches-or-crosses', 'never-touches'].includes(answer)
                    : key === 'comprehension-2' ? [2, 7, 23, 30].includes(answer) : answer === null
        if (!participant || !step || !validAnswer) return reply.code(400).send({ error: 'Invalid study check' })
        const attempt = request.body?.attempt
        if (step.maxAttempts && (!Number.isInteger(attempt) || attempt < 1 || attempt > step.maxAttempts)) {
            return reply.code(400).send({ error: 'Invalid attempt number' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && !canAccessStudyStep(step, progress)) {
            return reply.code(409).send({ error: 'Complete the preceding study steps first.' })
        }
        const isCorrect = step.answer === undefined ? null : answer === step.answer || (key === 'attention-1' && answer === 2)
        if (step.maxAttempts) {
            if (key.startsWith('attention-')) {
                const outcome = await getStudyCheckOutcome(fastify.mysql, participant, key)
                if (outcome !== null) return studyCheckResult([], step, outcome)
            }
            const attempts = await saveStudyCheckAttempt(fastify.mysql, participant, {
                key, answer, isCorrect, attempt, maxAttempts: step.maxAttempts
            })
            return studyCheckResult(attempts, step)
        }
        await saveStudyCheck(fastify.mysql, participant, { key, answer, isCorrect })
        return { nextUrl: step.next }
    })
    for (const [file, type] of [['study-checks.js', 'application/javascript; charset=utf-8'], ['study-checks.css', 'text/css; charset=utf-8']]) {
        fastify.get(`/${file}`, async (_request, reply) => sendAsset(reply, `../public/${file}`, type))
    }
    for (const number of [1, 2]) {
        fastify.get(`/comprehension-check/check-${number}.html`, async (request, reply) => {
            const participant = await participantFromSession(fastify, request)
            if (!participant) return reply.redirect(consentUrl(request))
            const progress = await getStudyTaskProgress(fastify.mysql, participant)
            const step = studySteps[`comprehension-${number}`]
            if (!STUDY_DEBUG_MODE && step.prerequisites.some(key => !progress.completedChecks.includes(key))) {
                return reply.redirect(`${progress.nextPage}${new URL(request.url, 'http://localhost').search}`)
            }
            return sendAsset(reply, `../public/comprehension-check/check-${number}.html`, 'text/html; charset=utf-8')
        })
    }
    for (const [file, type] of [
        ['informed-consent.html', 'text/html; charset=utf-8'],
        ['informed-consent.css', 'text/css; charset=utf-8'],
        ['informed-consent.js', 'application/javascript; charset=utf-8'],
        ['participant-information.txt', 'text/plain; charset=utf-8']
    ]) {
        fastify.get(`/informed-consent/${file}`, async (_request, reply) => {
            reply.header('Cache-Control', 'no-store')
            return sendAsset(reply, `../public/informed-consent/${file}`, type)
        })
    }
    fastify.post('/informed-consent', async (request, reply) => {
        const { decision, confirmations, version } = request.body ?? {}
        const validConfirmations = Array.isArray(confirmations) && confirmations.length === 1 && confirmations[0] === 1
        if (version !== CONSENT_VERSION || !['accepted', 'declined'].includes(decision) || (decision === 'accepted' && !validConfirmations)) {
            return reply.code(400).send({ error: 'Please confirm the consent declaration and submit the current consent form.' })
        }
        const token = cookieValue(request.headers.cookie, 'study_participant_id')
        const existing = token ? await findParticipantSession(fastify.mysql, token) : null
        const submitted = participantFrom(request.body)
        const sameParticipant = existing && (!submitted || ['prolificPid', 'studyId', 'sessionId'].every(key => existing[key] === submitted[key].trim()))
        if (decision === 'declined') {
            if (sameParticipant) await saveStudyConsent(fastify.mysql, existing, { version, decision, confirmations: [] })
            setParticipantCookie(reply, request, '')
            return { accepted: false, completionUrl: STUDY_DEBUG_MODE ? null : 'https://app.prolific.com/submissions/complete?cc=CM38B91O' }
        }
        let participant = sameParticipant ? existing : null
        if (!participant) {
            const anonymousId = `anonymous:${randomUUID()}`
            const details = submitted ?? { prolificPid: anonymousId, studyId: anonymousId, sessionId: anonymousId }
            const session = await createParticipantSession(fastify.mysql, { participantToken: randomUUID(), ...details })
            participant = { participantToken: session.participant_token }
        }
        await saveStudyConsent(fastify.mysql, participant, { version, decision, confirmations })
        setParticipantCookie(reply, request, participant.participantToken)
        return { accepted: true, nextUrl: '/instructions.html' }
    })
    fastify.get('/task-:taskNumber.html', async (request, reply) => {
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        if (!taskNumber) return reply.code(404).send({ error: 'Task not found' })
        const search = new URL(request.url, 'http://localhost').search
        return reply.redirect(`/tasks/task-${taskNumber}.html${search}`)
    })
    fastify.get('/final-questionnaire.html', async (request, reply) => {
        const search = new URL(request.url, 'http://localhost').search
        return reply.redirect(`/final-questionnaire/final-questionnaire.html${search}`)
    })
    const questionAssets = [
        ['media/introduction-1080p.chapters.vtt', 'text/vtt; charset=utf-8'],
        ['media/additional-video.chapters.vtt', 'text/vtt; charset=utf-8'],
        ['video-chapters.js', 'application/javascript; charset=utf-8'],
        ['video-chapters.json', 'application/json; charset=utf-8'],
        ['introduction-chapters.vtt', 'text/vtt; charset=utf-8'],
        ['additional-chapters.vtt', 'text/vtt; charset=utf-8'],
        ['instructions-example.js', 'application/javascript; charset=utf-8'],
        ['attention-test/group-1-question.html', 'text/html; charset=utf-8'],
        ['attention-test/intersects-question.html', 'text/html; charset=utf-8'],
        ['attention-test/group-1-question.png', 'image/png'],
        ['attention-test/intersects-question.png', 'image/png'],
        ['attention-test/examples.css', 'text/css; charset=utf-8'],
        ['attention-test/examples.js', 'application/javascript; charset=utf-8'],
        ['comprehension-check/figures.js', 'application/javascript; charset=utf-8'],
        ['comprehension-check/comprehension.css', 'text/css; charset=utf-8'],
        ['vendor/d3.min.js', 'application/javascript; charset=utf-8'],
        ['vendor/TimeWidget.min.js', 'application/javascript; charset=utf-8'],
        ['vendor/d3.LICENSE', 'text/plain; charset=utf-8'],
        ['vendor/TimeWidget.LICENSE', 'text/plain; charset=utf-8']
    ]
    for (const [file, type] of questionAssets) {
        fastify.get(`/${file}`, async (request, reply) => {
            if (file.startsWith('attention-test/') && file.endsWith('.html')) {
                const participant = await participantFromSession(fastify, request)
                if (!participant) return reply.redirect(consentUrl(request))
                if (!STUDY_DEBUG_MODE) {
                    const step = file.includes('intersects') ? studySteps['attention-2'] : studySteps['attention-1']
                    const progress = await getStudyTaskProgress(fastify.mysql, participant)
                    if (!canAccessStudyStep(step, progress)) {
                        return reply.redirect(`${progress.nextPage}${new URL(request.url, 'http://localhost').search}`)
                    }
                }
            }
            return sendAsset(reply, `../public/${file}`, type)
        })
    }
    fastify.get('/final-questionnaire/final-questionnaire.html', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.redirect(consentUrl(request))
        if (!STUDY_DEBUG_MODE) {
            const search = new URL(request.url, 'http://localhost').search
            const progress = await getStudyTaskProgress(fastify.mysql, participant)
            if (progress.nextPage !== '/final-questionnaire/final-questionnaire.html') return reply.redirect(`${progress.nextPage}${search}`)
            if (progress.questionnaireCompleted) return reply.redirect(await studyCompletionUrl(fastify.mysql, participant))
        }
        return sendAsset(reply, '../public/final-questionnaire/final-questionnaire.html', 'text/html; charset=utf-8')
    })
    fastify.get('/final-questionnaire/final-questionnaire.js', async (_request, reply) =>
        sendAsset(reply, '../public/final-questionnaire/final-questionnaire.js', 'application/javascript; charset=utf-8'))
    fastify.get('/final-questionnaire/final-questionnaire.css', async (_request, reply) =>
        sendAsset(reply, '../public/final-questionnaire/final-questionnaire.css', 'text/css; charset=utf-8'))
    fastify.post('/final-questionnaire', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.code(401).send({ error: 'Start the study before completing the questionnaire.' })
        const questionnaire = request.body
        const textFields = ['most_confusing', 'most_useful', 'improvements']
        if (!questionnaire || !finalQuestionnaireRatingFields.every(field => Number.isInteger(questionnaire[field]) && questionnaire[field] >= 1 && questionnaire[field] <= 5) ||
            !textFields.every(field => typeof questionnaire[field] === 'string' && questionnaire[field].length <= 5000)) {
            return reply.code(400).send({ error: 'Please rate all nine statements from 1 to 5 and limit each open answer to 5,000 characters.' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && progress.nextPage !== '/final-questionnaire/final-questionnaire.html') {
            return reply.code(409).send({ error: 'Complete all nine tasks before submitting the questionnaire.' })
        }
        await saveFinalQuestionnaire(fastify.mysql, participant, questionnaire)
        return { completionUrl: STUDY_DEBUG_MODE ? null : await studyCompletionUrl(fastify.mysql, participant) }
    })
    fastify.get('/', async (request, reply) => reply.redirect(consentUrl(request)))
    fastify.get('/index.html', async (request, reply) => reply.redirect(consentUrl(request)))
    fastify.get('/instructions.html', async (request, reply) => {
        if (!await participantFromSession(fastify, request)) return reply.redirect(consentUrl(request))
        return sendAsset(reply, '../public/index.html', 'text/html; charset=utf-8')
    })
    fastify.get('/introduction.html', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.redirect(consentUrl(request))
        reply.header('Referrer-Policy', 'strict-origin-when-cross-origin')
        return reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/introduction.html', import.meta.url)))
    })
    fastify.get('/additional-video.html', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.redirect(consentUrl(request))
        if (!STUDY_DEBUG_MODE) {
            const progress = await getStudyTaskProgress(fastify.mysql, participant)
            if (!canAccessStudyStep(studySteps['video-2'], progress)) {
                return reply.redirect(`${progress.nextPage}${new URL(request.url, 'http://localhost').search}`)
            }
        }
        return sendAsset(reply, '../public/additional-video.html', 'text/html; charset=utf-8')
    })
    fastify.get('/cheat-sheet.html', async (_request, reply) =>
        reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/cheat-sheet.html', import.meta.url))))
    fastify.get('/study-config', async (_request, reply) => {
        reply.header('Cache-Control', 'no-store')
        return { debugMode: STUDY_DEBUG_MODE }
    })
    fastify.get('/time-widget.js', async (_request, reply) => reply.redirect(TIME_WIDGET_SCRIPT_URL))
    fastify.get('/tasks/task-:taskNumber.html', async (request, reply) => {
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        if (!taskNumber) return reply.code(404).send({ error: 'Task not found' })
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.redirect(consentUrl(request))
        if (!STUDY_DEBUG_MODE) {
            const progress = await getStudyTaskProgress(fastify.mysql, participant)
            if (progress.nextPage !== `/tasks/task-${taskNumber}.html`) return reply.redirect(`${progress.nextPage}${new URL(request.url, 'http://localhost').search}`)
        }
        return reply.type('text/html; charset=utf-8').send(await renderTaskPage(taskNumber))
    })
    fastify.get('/tasks/task-:taskNumber-part-2.html', async (request, reply) => {
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        if (![7, 8, 9].includes(taskNumber)) return reply.code(404).send({ error: 'Task part not found' })
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.redirect(consentUrl(request))
        if (!STUDY_DEBUG_MODE) {
            const progress = await getStudyTaskProgress(fastify.mysql, participant)
            if (progress.nextPage !== `/tasks/task-${taskNumber}.html`) return reply.redirect(`${progress.nextPage}${new URL(request.url, 'http://localhost').search}`)
        }
        return reply.type('text/html; charset=utf-8').send(await renderTaskPage(taskNumber, 2))
    })
    fastify.get('/data/weather.csv', async (_request, reply) =>
        sendAsset(reply, '../public/data/Weather.csv', 'text/csv; charset=utf-8'))
    fastify.get('/data/weather-with-station-groups.csv', async (_request, reply) =>
        sendAsset(reply, '../public/data/WeatherWithStationGroups.csv', 'text/csv; charset=utf-8'))
    fastify.get('/data/station-groups.json', async (_request, reply) =>
        sendAsset(reply, '../public/data/station-groups.json', 'application/json; charset=utf-8'))
    fastify.get('/study-weather.js', async (_request, reply) =>
        sendAsset(reply, '../public/study-weather.js', 'application/javascript; charset=utf-8'))
    fastify.get('/tasks/task-page.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/tasks/task-page.js', import.meta.url))))
    fastify.get('/tasks/task-events.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/tasks/task-events.js', import.meta.url))))
    fastify.get('/tasks/task-widget-state.js', async (_request, reply) =>
        sendAsset(reply, '../public/tasks/task-widget-state.js', 'application/javascript; charset=utf-8'))
    fastify.get('/reference-guide.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/reference-guide.js', import.meta.url))))
    fastify.get('/tasks/task-page.css', async (_request, reply) =>
        reply.type('text/css; charset=utf-8').send(await readFile(new URL('../public/tasks/task-page.css', import.meta.url))))
    fastify.get('/study-common.css', async (_request, reply) =>
        sendAsset(reply, '../public/study-common.css', 'text/css; charset=utf-8'))
    fastify.get('/study-page.css', async (_request, reply) =>
        reply.type('text/css; charset=utf-8').send(await readFile(new URL('../public/study-page.css', import.meta.url))))
    fastify.post('/participants', async (request, reply) => {
        const existing = await participantFromSession(fastify, request)
        if (existing) return reply.code(204).send()
        return reply.code(403).send({ error: 'Informed consent is required before starting the study.' })
    })
    fastify.get('/study-tasks/progress', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.code(401).send({ error: 'Start task 1 from the Prolific link' })
        return getStudyTaskProgress(fastify.mysql, participant)
    })
    fastify.post('/study-tasks/:taskNumber/interactions', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        const { interactionType, elapsedMs, payload, widgetState } = request.body ?? {}
        if (!participant || !taskNumber || typeof interactionType !== 'string' || interactionType.length > 64 || !Number.isInteger(elapsedMs) || elapsedMs < 0) {
            return reply.code(400).send({ error: 'Invalid interaction data' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && (progress.nextTaskNumber !== taskNumber || progress.nextPage !== `/tasks/task-${taskNumber}.html`)) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await addTaskInteraction(fastify.mysql, participant, { taskNumber, interactionType, elapsedMs, payload: payload ?? null, widgetState: widgetState ?? null })
        return reply.code(204).send()
    })
    fastify.post('/study-tasks/:taskNumber/interactions/batch', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        const { interactions } = request.body ?? {}
        const validInteractions = Array.isArray(interactions) && interactions.length <= 1000 && interactions.every(interaction =>
            typeof interaction?.interactionType === 'string' && interaction.interactionType.length > 0 && interaction.interactionType.length <= 64 &&
            Number.isInteger(interaction.elapsedMs) && interaction.elapsedMs >= 0
        )
        if (!participant || !taskNumber || !validInteractions) {
            return reply.code(400).send({ error: 'Invalid interaction batch' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && (progress.nextTaskNumber !== taskNumber || progress.nextPage !== `/tasks/task-${taskNumber}.html`)) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await addTaskInteractions(fastify.mysql, participant, { taskNumber, interactions })
        return reply.code(204).send()
    })
    fastify.get('/study-tasks/:taskNumber/answer', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        if (!participant || !taskNumber) return reply.code(400).send({ error: 'Invalid task' })
        reply.header('Cache-Control', 'no-store')
        return { answer: await getTaskAnswer(fastify.mysql, participant, taskNumber) }
    })
    fastify.post('/study-tasks/:taskNumber/answer', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        const { completionSeconds, answers, finalResult } = request.body ?? {}
        if (!participant || !taskNumber || !Number.isInteger(completionSeconds) || completionSeconds < 0 || completionSeconds > MAX_TASK_ANSWER || !isValidTaskAnswers(answers, taskNumber)) {
            return reply.code(400).send({ error: 'Invalid task answer' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && (progress.nextTaskNumber !== taskNumber || progress.nextPage !== `/tasks/task-${taskNumber}.html`)) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await saveTaskAnswer(fastify.mysql, participant, { taskNumber, completionSeconds, answers, finalResult: finalResult ?? null, debugMode: STUDY_DEBUG_MODE })
        return reply.code(204).send()
    })
    fastify.post('/study-tasks/:taskNumber/complete', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        const { taskResponse } = request.body ?? {}
        if (!participant || !taskNumber) return reply.code(400).send({ error: 'Invalid task' })
        const savedAnswer = await getTaskAnswer(fastify.mysql, participant, taskNumber)
        if (!savedAnswer) return reply.code(409).send({ error: 'Submit the task answer first' })
        const response = { ...taskResponse, answers: savedAnswer.answers, answer: taskNumber === 9 ? null : savedAnswer.answers[0] }
        if (!isValidTaskResponse(response, taskNumber)) {
            return reply.code(400).send({ error: 'Invalid completion data' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && (progress.nextTaskNumber !== taskNumber || progress.nextPage !== `/tasks/task-${taskNumber}.html`)) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await completeTaskAttempt(fastify.mysql, participant, {
            taskNumber,
            confidence: response.confidence ?? null,
            difficulty: response.difficulty,
            believesCorrect: response.believesCorrect ?? null,
            comments: response.comments
        })
        return reply.code(204).send()
    })
}

export default routes
