import { addTaskInteraction, addTaskInteractions, completeTaskAttempt, createParticipantSession, createTask, createUser, findParticipantSession, findTask, getStudyTaskProgress, listTaskEvents, listTasks, listUsers, registerParticipant, updateTask } from './database.js'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

const TASK_STATES = new Set(['pending', 'in_progress', 'completed'])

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
    return Number.isInteger(taskNumber) && taskNumber >= 1 && taskNumber <= 8 ? taskNumber : null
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

async function taskOr404(fastify, reply, id) {
    const task = await findTask(fastify.mysql, id)
    if (!task) { reply.code(404).send({ error: 'Task not found' }); return null }
    return task
}

async function routes(fastify) {
    fastify.get('/', async (_request, reply) => reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/index.html', import.meta.url))))
    fastify.get('/introduction.html', async (_request, reply) =>
        reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/introduction.html', import.meta.url))))
    fastify.get('/cheat-sheet.html', async (_request, reply) =>
        reply.type('text/html; charset=utf-8').send(await readFile(new URL('../public/cheat-sheet.html', import.meta.url))))
    fastify.get('/task-:taskNumber.html', async (request, reply) => {
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        if (!taskNumber) return reply.code(404).send({ error: 'Task not found' })
        return reply.type('text/html; charset=utf-8').send(await readFile(new URL(`../public/task-${taskNumber}.html`, import.meta.url)))
    })
    fastify.get('/data/weather.csv', async (_request, reply) =>
        sendAsset(reply, '../public/data/Weather.csv', 'text/csv; charset=utf-8'))
    fastify.get('/task-page.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/task-page.js', import.meta.url))))
    fastify.get('/task-events.js', async (_request, reply) =>
        reply.type('application/javascript; charset=utf-8').send(await readFile(new URL('../public/task-events.js', import.meta.url))))
    fastify.get('/task-page.css', async (_request, reply) =>
        reply.type('text/css; charset=utf-8').send(await readFile(new URL('../public/task-page.css', import.meta.url))))
    fastify.get('/study-page.css', async (_request, reply) =>
        reply.type('text/css; charset=utf-8').send(await readFile(new URL('../public/study-page.css', import.meta.url))))
    fastify.post('/participants', async (request, reply) => {
        const participant = participantFrom(request.body) ?? (() => {
            const anonymousId = `anonymous:${randomUUID()}`
            return { prolificPid: anonymousId, studyId: anonymousId, sessionId: anonymousId }
        })()
        await registerParticipant(fastify.mysql, participant)
        const session = await createParticipantSession(fastify.mysql, { participantToken: randomUUID(), ...participant })
        reply.header('Set-Cookie', `study_participant_id=${encodeURIComponent(session.participant_token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`)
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
        if (progress.nextTaskNumber !== taskNumber) return reply.code(409).send({ error: 'This task is not unlocked yet' })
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
        if (progress.nextTaskNumber !== taskNumber) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await addTaskInteractions(fastify.mysql, participant, { taskNumber, interactions })
        return reply.code(204).send()
    })
    fastify.post('/study-tasks/:taskNumber/complete', async (request, reply) => {
        const participant = await participantFromSession(fastify, request)
        const taskNumber = taskNumberOrNull(request.params.taskNumber)
        const { completionSeconds, finalResult } = request.body ?? {}
        if (!participant || !taskNumber || !Number.isInteger(completionSeconds) || completionSeconds < 0) {
            return reply.code(400).send({ error: 'Invalid completion data' })
        }
        const progress = await getStudyTaskProgress(fastify.mysql, participant)
        if (progress.nextTaskNumber !== taskNumber) return reply.code(409).send({ error: 'This task is not unlocked yet' })
        await completeTaskAttempt(fastify.mysql, participant, { taskNumber, completionSeconds, finalResult: finalResult ?? null })
        return reply.code(204).send()
    })
    fastify.post('/users', async (request, reply) => {
        const { name, email } = request.body ?? {}
        if (!name?.trim() || !email?.trim()) return reply.code(400).send({ error: 'name and email are required' })
        try { return reply.code(201).send(await createUser(fastify.mysql, { name, email })) }
        catch (error) {
            if (error.code === 'ER_DUP_ENTRY') return reply.code(409).send({ error: 'A user with this email already exists' })
            throw error
        }
    })
    fastify.get('/users', async () => listUsers(fastify.mysql))
    fastify.post('/tasks', async (request, reply) => {
        const task = request.body ?? {}
        if (!Number.isInteger(task.user_id) || !task.title?.trim()) return reply.code(400).send({ error: 'user_id and title are required' })
        const created = await createTask(fastify.mysql, task)
        return created ? reply.code(201).send(created) : reply.code(404).send({ error: 'User not found' })
    })
    fastify.get('/tasks', async request => listTasks(fastify.mysql, request.query ?? {}))
    fastify.get('/tasks/:id', async (request, reply) => taskOr404(fastify, reply, Number(request.params.id)))
    fastify.patch('/tasks/:id', async (request, reply) => {
        const changes = request.body ?? {}
        if (changes.status !== undefined && !TASK_STATES.has(changes.status)) return reply.code(400).send({ error: 'status must be pending, in_progress, or completed' })
        const result = await updateTask(fastify.mysql, Number(request.params.id), changes)
        if (result.userNotFound) return reply.code(404).send({ error: 'User not found' })
        return result.task ? result.task : reply.code(404).send({ error: 'Task not found' })
    })
    fastify.get('/tasks/:id/events', async (request, reply) => {
        const task = await taskOr404(fastify, reply, Number(request.params.id))
        return task ? listTaskEvents(fastify.mysql, task.id) : undefined
    })
}

export default routes
