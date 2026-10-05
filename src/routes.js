import { addTaskInteraction, addTaskInteractions, completeTaskAttempt, createParticipantSession, findParticipantSession, getStudyTaskProgress, saveFinalQuestionnaire } from './database.js'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

const STUDY_DEBUG_MODE = process.env.STUDY_DEBUG_MODE === 'true'
const TIME_WIDGET_SCRIPT_URL = process.env.TIME_WIDGET_SCRIPT_URL || 'https://cdn.jsdelivr.net/npm/time-widget@latest/dist/TimeWidget.min.js'
const MAX_TASK_ANSWER = 4294967295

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
    return participantToken ? findParticipantSession(fastify.mysql, participantToken) : null
}

async function sendAsset(reply, file, type) {
    reply.type(type)
    return reply.send(await readFile(new URL(file, import.meta.url)))
}

function isValidTaskResponse(response, taskNumber) {
    const validCount = value => Number.isInteger(value) && value >= 0 && value <= MAX_TASK_ANSWER
    const groupChoices = ['Coastal Stations', 'Interior Stations', 'Both groups have the same number of stations']
    const expectedAnswers = taskNumber >= 6 ? 2 : 1
    return Array.isArray(response?.answers) && response.answers.length === expectedAnswers &&
        response.answers.every(taskNumber === 9 ? value => groupChoices.includes(value) : validCount) &&
        (taskNumber === 9 ? response.answer === null : response.answer === response.answers[0]) &&
        typeof response.comments === 'string' && response.comments.length <= 5000 &&
        Number.isInteger(response.difficulty) && response.difficulty >= 1 && response.difficulty <= 5 &&
        typeof response.believesCorrect === 'boolean' &&
        Number.isInteger(response.confidence) && response.confidence >= 1 && response.confidence <= 5
}

async function routes(fastify) {
    fastify.get('/final-questionnaire.html', async (request, reply) => {
        if (!STUDY_DEBUG_MODE) {
            const participant = await participantFromSession(fastify, request)
            const search = new URL(request.url, 'http://localhost').search
            if (!participant) return reply.redirect(`/task-1.html${search}`)
            const progress = await getStudyTaskProgress(fastify.mysql, participant)
            if (progress.nextTaskNumber !== null) return reply.redirect(`/task-${progress.nextTaskNumber}.html${search}`)
            if (progress.questionnaireCompleted) return reply.redirect('https://app.prolific.com/submissions/complete?cc=CZPGXD6J')
        }
        return sendAsset(reply, '../public/final-questionnaire.html', 'text/html; charset=utf-8')
    })
    fastify.get('/final-questionnaire.js', async (_request, reply) =>
        sendAsset(reply, '../public/final-questionnaire.js', 'application/javascript; charset=utf-8'))
    fastify.get('/final-questionnaire.css', async (_request, reply) =>
        sendAsset(reply, '../public/final-questionnaire.css', 'text/css; charset=utf-8'))
    fastify.post('/final-questionnaire', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        if (!participant) return reply.code(401).send({ error: 'Start the study before completing the questionnaire.' })
        const questionnaire = request.body
        const ratingFields = ['understood_purpose', 'understood_semantics', 'understood_aggregation',
            'understood_groups', 'pattern_reuse', 'easy_to_learn', 'without_assistance', 'confident_other_dataset']
        const textFields = ['most_confusing', 'most_useful', 'improvements']
        if (!questionnaire || !ratingFields.every(field => Number.isInteger(questionnaire[field]) && questionnaire[field] >= 1 && questionnaire[field] <= 5) ||
            !textFields.every(field => typeof questionnaire[field] === 'string' && questionnaire[field].length <= 5000)) {
            return reply.code(400).send({ error: 'Please rate all eight statements from 1 to 5 and limit each open answer to 5,000 characters.' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && progress.nextTaskNumber !== null) {
            return reply.code(409).send({ error: 'Complete all nine tasks before submitting the questionnaire.' })
        }
        await saveFinalQuestionnaire(fastify.mysql, participant, questionnaire)
        return { completionUrl: STUDY_DEBUG_MODE ? null : 'https://app.prolific.com/submissions/complete?cc=CZPGXD6J' }
    })
    fastify.get('/', async (_request, reply) => reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/index.html', import.meta.url))))
    fastify.get('/introduction.html', async (_request, reply) => {
        reply.header('Referrer-Policy', 'strict-origin-when-cross-origin')
        return reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/introduction.html', import.meta.url)))
    })
    fastify.get('/cheat-sheet.html', async (_request, reply) =>
        reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/cheat-sheet.html', import.meta.url))))
    fastify.get('/study-config', async (_request, reply) => {
        reply.header('Cache-Control', 'no-store')
        return { debugMode: STUDY_DEBUG_MODE }
    })
    fastify.get('/time-widget.js', async (_request, reply) => reply.redirect(TIME_WIDGET_SCRIPT_URL))
    fastify.get('/task-:taskNumber.html', async (request, reply) => {
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        if (!taskNumber) return reply.code(404).send({ error: 'Task not found' })
        return reply.type('text/html; charset=utf-8').send(await readFile(new URL(`../public/task-${taskNumber}.html`, import.meta.url)))
    })
    fastify.get('/data/weather.csv', async (_request, reply) =>
        sendAsset(reply, '../public/data/Weather.csv', 'text/csv; charset=utf-8'))
    fastify.get('/data/weather-with-station-groups.csv', async (_request, reply) =>
        sendAsset(reply, '../public/data/WeatherWithStationGroups.csv', 'text/csv; charset=utf-8'))
    fastify.get('/data/station-groups.json', async (_request, reply) =>
        sendAsset(reply, '../public/data/station-groups.json', 'application/json; charset=utf-8'))
    fastify.get('/task-page.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/task-page.js', import.meta.url))))
    fastify.get('/task-events.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/task-events.js', import.meta.url))))
    fastify.get('/reference-guide.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/reference-guide.js', import.meta.url))))
    fastify.get('/task-page.css', async (_request, reply) =>
        reply.type('text/css; charset=utf-8').send(await readFile(new URL('../public/task-page.css', import.meta.url))))
    fastify.get('/study-page.css', async (_request, reply) =>
        reply.type('text/css; charset=utf-8').send(await readFile(new URL('../public/study-page.css', import.meta.url))))
    fastify.post('/participants', async (request, reply) => {
        const participant = participantFrom(request.body) ?? (() => {
            const anonymousId = `anonymous:${randomUUID()}`
            return { prolificPid: anonymousId, studyId: anonymousId, sessionId: anonymousId }
        })()
        const session = await createParticipantSession(fastify.mysql, { participantToken: randomUUID(), ...participant })
        const secure = request.protocol === 'https' ? '; Secure' : ''
        reply.header('Set-Cookie', `study_participant_id=${encodeURIComponent(session.participant_token)}; Path=/${secure}; HttpOnly; SameSite=Lax; Max-Age=2592000`)
        return reply.code(204).send()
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
        if (!STUDY_DEBUG_MODE && progress.nextTaskNumber !== taskNumber) return reply.code(409).send({ error: 'This task is not unlocked yet' })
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
        if (!STUDY_DEBUG_MODE && progress.nextTaskNumber !== taskNumber) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await addTaskInteractions(fastify.mysql, participant, { taskNumber, interactions })
        return reply.code(204).send()
    })
    fastify.post('/study-tasks/:taskNumber/complete', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        const { completionSeconds, finalResult, taskResponse } = request.body ?? {}
        if (!participant || !taskNumber || !Number.isInteger(completionSeconds) || completionSeconds < 0 || !isValidTaskResponse(taskResponse, taskNumber)) {
            return reply.code(400).send({ error: 'Invalid completion data' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (!STUDY_DEBUG_MODE && progress.nextTaskNumber !== taskNumber) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await completeTaskAttempt(fastify.mysql, participant, {
            taskNumber,
            completionSeconds,
            response: taskResponse.answers.length === 1 ? taskResponse.answers[0] : taskResponse.answers,
            confidence: taskResponse.confidence,
            difficulty: taskResponse.difficulty,
            believesCorrect: taskResponse.believesCorrect,
            comments: taskResponse.comments,
            finalStatus: finalResult ?? null
        })
        return reply.code(204).send()
    })
}

export default routes
