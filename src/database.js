import mysql from '@fastify/mysql'
import fastifyPlugin from 'fastify-plugin'
import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { createConnection } from 'mysql2/promise'

// .env contiene credenciales locales y no debe versionarse. El ejemplo solo
// se usa como respaldo para facilitar el primer arranque de desarrollo.
if (existsSync('.env')) {
    loadEnvFile('.env')
} else if (existsSync('.env.example')) {
    loadEnvFile('.env.example')
}

const taskSelect = `
    SELECT tasks.*, users.name AS user_name, users.email AS user_email,
           CASE WHEN tasks.completed_at IS NOT NULL
                THEN TIMESTAMPDIFF(SECOND, COALESCE(tasks.started_at, tasks.created_at), tasks.completed_at)
                ELSE NULL END AS completion_time_seconds
    FROM tasks INNER JOIN users ON users.id = tasks.user_id
`

const schema = `
    CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL, email VARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS tasks (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
        title VARCHAR(255) NOT NULL, description TEXT NULL,
        status ENUM('pending', 'in_progress', 'completed') NOT NULL DEFAULT 'pending',
        due_at DATETIME NULL, started_at DATETIME NULL, completed_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_tasks_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
        INDEX idx_tasks_user_id (user_id)
    );
    CREATE TABLE IF NOT EXISTS task_events (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, task_id BIGINT UNSIGNED NOT NULL,
        event_type VARCHAR(64) NOT NULL, details JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_task_events_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        INDEX idx_task_events_task_id (task_id)
    );
    CREATE TABLE IF NOT EXISTS study_participants (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        prolific_pid VARCHAR(191) NOT NULL,
        study_id VARCHAR(191) NOT NULL,
        session_id VARCHAR(191) NOT NULL,
        first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_study_participant_session (prolific_pid, study_id, session_id)
    );
    CREATE TABLE IF NOT EXISTS study_participant_sessions (
        participant_token CHAR(36) PRIMARY KEY,
        prolific_pid VARCHAR(191) NOT NULL,
        study_id VARCHAR(191) NOT NULL,
        session_id VARCHAR(191) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_participant_session_identity (prolific_pid, study_id, session_id)
    );
    CREATE TABLE IF NOT EXISTS study_task_attempts (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        prolific_pid VARCHAR(191) NOT NULL,
        study_id VARCHAR(191) NOT NULL,
        session_id VARCHAR(191) NOT NULL,
        task_number TINYINT UNSIGNED NOT NULL,
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at DATETIME NULL,
        completion_seconds INT UNSIGNED NULL,
        final_result JSON NULL,
        UNIQUE KEY uq_study_task_attempt (prolific_pid, study_id, session_id, task_number),
        INDEX idx_study_task_session (session_id, task_number)
    );
    CREATE TABLE IF NOT EXISTS study_task_interactions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        task_attempt_id BIGINT UNSIGNED NOT NULL,
        participant_token CHAR(36) NULL,
        task_number TINYINT UNSIGNED NULL,
        interaction_type VARCHAR(64) NOT NULL,
        elapsed_ms INT UNSIGNED NOT NULL,
        payload JSON NULL,
        widget_state JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_study_task_interaction_attempt FOREIGN KEY (task_attempt_id) REFERENCES study_task_attempts(id) ON DELETE CASCADE,
        INDEX idx_study_task_interactions_attempt (task_attempt_id, id),
        INDEX idx_study_task_interactions_participant_task (participant_token, task_number, id)
    );
`

/** Registra el pool de @fastify/mysql y crea las tablas si aún no existen. */
function connectionOptions() {
    return {
        host: process.env.MYSQL_HOST ?? '127.0.0.1',
        port: Number(process.env.MYSQL_PORT ?? 3306),
        user: process.env.MYSQL_USER ?? 'root',
        password: process.env.MYSQL_PASSWORD ?? '',
        database: process.env.MYSQL_DATABASE ?? 'task_manager'
    }
}

async function ensureDatabase(options) {
    const connection = await createConnection({
        host: options.host,
        port: options.port,
        user: options.user,
        password: options.password
    })
    try {
        // El identificador se escapa para no interpolar valores sin validar en SQL.
        const databaseName = options.database.replaceAll('`', '``')
        await connection.query(`CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    } finally {
        await connection.end()
    }
}

/** Solo para desarrollo: elimina la base configurada antes de recrear el esquema. */
async function resetDatabase(options) {
    const connection = await createConnection({
        host: options.host,
        port: options.port,
        user: options.user,
        password: options.password
    })
    try {
        const databaseName = options.database.replaceAll('`', '``')
        await connection.query(`DROP DATABASE IF EXISTS \`${databaseName}\``)
    } finally {
        await connection.end()
    }
}

async function migrateInteractionRelationships(mysqlClient) {
    const [columns] = await mysqlClient.query('SHOW COLUMNS FROM study_task_interactions')
    const columnNames = new Set(columns.map(column => column.Field))
    if (!columnNames.has('participant_token')) {
        await mysqlClient.query('ALTER TABLE study_task_interactions ADD COLUMN participant_token CHAR(36) NULL AFTER task_attempt_id')
    }
    if (!columnNames.has('task_number')) {
        await mysqlClient.query('ALTER TABLE study_task_interactions ADD COLUMN task_number TINYINT UNSIGNED NULL AFTER participant_token')
    }
    if (!columnNames.has('widget_state')) {
        await mysqlClient.query('ALTER TABLE study_task_interactions ADD COLUMN widget_state JSON NULL AFTER payload')
    }
    const [indexes] = await mysqlClient.query('SHOW INDEX FROM study_task_interactions')
    if (!indexes.some(index => index.Key_name === 'idx_study_task_interactions_participant_task')) {
        await mysqlClient.query('ALTER TABLE study_task_interactions ADD INDEX idx_study_task_interactions_participant_task (participant_token, task_number, id)')
    }
    await mysqlClient.query(`UPDATE study_task_interactions interactions
        INNER JOIN study_task_attempts attempts ON attempts.id = interactions.task_attempt_id
        INNER JOIN study_participant_sessions participants
            ON participants.prolific_pid = attempts.prolific_pid
            AND participants.study_id = attempts.study_id
            AND participants.session_id = attempts.session_id
        SET interactions.participant_token = COALESCE(interactions.participant_token, participants.participant_token),
            interactions.task_number = COALESCE(interactions.task_number, attempts.task_number)
        WHERE interactions.participant_token IS NULL OR interactions.task_number IS NULL`)
}

export const databasePlugin = fastifyPlugin(async function databasePlugin(fastify) {
    const options = connectionOptions()
    if (process.env.RESET_DATABASE_ON_START === 'true') await resetDatabase(options)
    await ensureDatabase(options)
    fastify.register(mysql, {
        promise: true,
        ...options,
        waitForConnections: true,
        connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT ?? 10)
    })
    fastify.addHook('onReady', async () => {
        for (const statement of schema.split(';').map(sql => sql.trim()).filter(Boolean)) {
            await fastify.mysql.query(statement)
        }
        await migrateInteractionRelationships(fastify.mysql)
    })
})

async function getTask(mysqlClient, id) {
    const [rows] = await mysqlClient.execute(`${taskSelect} WHERE tasks.id = ?`, [id])
    return rows[0] ?? null
}

async function addEvent(mysqlClient, taskId, eventType, details = null) {
    await mysqlClient.execute('INSERT INTO task_events (task_id, event_type, details) VALUES (?, ?, ?)',
        [taskId, eventType, details ? JSON.stringify(details) : null])
}

export async function createUser(mysqlClient, { name, email }) {
    const [result] = await mysqlClient.execute('INSERT INTO users (name, email) VALUES (?, ?)',
        [name.trim(), email.trim().toLowerCase()])
    const [rows] = await mysqlClient.execute('SELECT * FROM users WHERE id = ?', [result.insertId])
    return rows[0]
}

export async function listUsers(mysqlClient) {
    const [rows] = await mysqlClient.query('SELECT * FROM users ORDER BY id')
    return rows
}

/** Records a Prolific visit without duplicating the same session. */
export async function registerParticipant(mysqlClient, { prolificPid, studyId, sessionId }) {
    await mysqlClient.execute(
        `INSERT INTO study_participants (prolific_pid, study_id, session_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE last_seen_at = CURRENT_TIMESTAMP`,
        [prolificPid.trim(), studyId.trim(), sessionId.trim()]
    )
}

export async function createParticipantSession(mysqlClient, { participantToken, prolificPid, studyId, sessionId }) {
    await mysqlClient.execute(
        `INSERT IGNORE INTO study_participant_sessions (participant_token, prolific_pid, study_id, session_id)
         VALUES (?, ?, ?, ?)`,
        [participantToken, prolificPid.trim(), studyId.trim(), sessionId.trim()]
    )
    const [rows] = await mysqlClient.execute(
        `SELECT participant_token, prolific_pid, study_id, session_id FROM study_participant_sessions
         WHERE prolific_pid = ? AND study_id = ? AND session_id = ?`,
        [prolificPid.trim(), studyId.trim(), sessionId.trim()]
    )
    return rows[0]
}

export async function findParticipantSession(mysqlClient, participantToken) {
    const [rows] = await mysqlClient.execute(
        `SELECT participant_token, prolific_pid, study_id, session_id FROM study_participant_sessions WHERE participant_token = ?`,
        [participantToken]
    )
    return rows[0]
        ? { participantToken: rows[0].participant_token, prolificPid: rows[0].prolific_pid, studyId: rows[0].study_id, sessionId: rows[0].session_id }
        : null
}

async function getOrCreateTaskAttempt(mysqlClient, { prolificPid, studyId, sessionId, taskNumber }) {
    const [result] = await mysqlClient.execute(
        `INSERT INTO study_task_attempts (prolific_pid, study_id, session_id, task_number)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
        [prolificPid.trim(), studyId.trim(), sessionId.trim(), taskNumber]
    )
    return result.insertId
}

export async function addTaskInteraction(mysqlClient, participant, { taskNumber, interactionType, elapsedMs, payload, widgetState }) {
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    await mysqlClient.execute(
        `INSERT INTO study_task_interactions (task_attempt_id, participant_token, task_number, interaction_type, elapsed_ms, payload, widget_state)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [taskAttemptId, participant.participantToken, taskNumber, interactionType, elapsedMs, JSON.stringify(payload), JSON.stringify(widgetState ?? null)]
    )
}

export async function addTaskInteractions(mysqlClient, participant, { taskNumber, interactions }) {
    if (interactions.length === 0) return
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    const placeholders = interactions.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')
    const values = interactions.flatMap(({ interactionType, elapsedMs, payload, widgetState }) => [
        taskAttemptId,
        participant.participantToken,
        taskNumber,
        interactionType,
        elapsedMs,
        JSON.stringify(payload ?? null),
        JSON.stringify(widgetState ?? null)
    ])
    await mysqlClient.execute(
        `INSERT INTO study_task_interactions (task_attempt_id, participant_token, task_number, interaction_type, elapsed_ms, payload, widget_state)
         VALUES ${placeholders}`,
        values
    )
}

export async function completeTaskAttempt(mysqlClient, participant, { taskNumber, completionSeconds, finalResult }) {
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    await mysqlClient.execute(
        `UPDATE study_task_attempts
         SET completed_at = CURRENT_TIMESTAMP, completion_seconds = ?, final_result = ?
         WHERE id = ?`,
        [completionSeconds, JSON.stringify(finalResult), taskAttemptId]
    )
}

export async function getStudyTaskProgress(mysqlClient, { prolificPid, studyId, sessionId }) {
    const [rows] = await mysqlClient.execute(
        `SELECT task_number FROM study_task_attempts
         WHERE prolific_pid = ? AND study_id = ? AND session_id = ? AND completed_at IS NOT NULL
         ORDER BY task_number`,
        [prolificPid.trim(), studyId.trim(), sessionId.trim()]
    )
    const completedTaskNumbers = rows.map(row => row.task_number)
    const nextTaskNumber = Array.from({ length: 8 }, (_, index) => index + 1)
        .find(taskNumber => !completedTaskNumbers.includes(taskNumber)) ?? null
    return { completedTaskNumbers, nextTaskNumber }
}

export async function createTask(mysqlClient, { user_id, title, description = null, due_at = null }) {
    const [users] = await mysqlClient.execute('SELECT id FROM users WHERE id = ?', [user_id])
    if (!users[0]) return null
    const connection = await mysqlClient.getConnection()
    try {
        await connection.beginTransaction()
        const [result] = await connection.execute('INSERT INTO tasks (user_id, title, description, due_at) VALUES (?, ?, ?, ?)',
            [user_id, title.trim(), description, due_at])
        await addEvent(connection, result.insertId, 'created', { user_id, title: title.trim() })
        await connection.commit()
        return await getTask(mysqlClient, result.insertId)
    } catch (error) {
        await connection.rollback()
        throw error
    } finally { connection.release() }
}

export async function listTasks(mysqlClient, { user_id, status }) {
    const conditions = []
    const values = []
    if (user_id !== undefined) { conditions.push('tasks.user_id = ?'); values.push(Number(user_id)) }
    if (status !== undefined) { conditions.push('tasks.status = ?'); values.push(status) }
    const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''
    const [rows] = await mysqlClient.execute(`${taskSelect}${where} ORDER BY tasks.id DESC`, values)
    return rows
}

export async function findTask(mysqlClient, id) { return getTask(mysqlClient, id) }

export async function updateTask(mysqlClient, taskId, changes) {
    const existing = await getTask(mysqlClient, taskId)
    if (!existing) return { task: null }
    if (changes.user_id !== undefined) {
        const [users] = await mysqlClient.execute('SELECT id FROM users WHERE id = ?', [changes.user_id])
        if (!users[0]) return { task: null, userNotFound: true }
    }
    const status = changes.status ?? existing.status
    const userId = changes.user_id ?? existing.user_id
    const title = changes.title?.trim() || existing.title
    const description = changes.description ?? existing.description
    const dueAt = changes.due_at ?? existing.due_at
    const startedAt = status === 'in_progress' && !existing.started_at ? new Date() : existing.started_at
    const completedAt = status === 'completed' && !existing.completed_at ? new Date() : existing.completed_at
    const connection = await mysqlClient.getConnection()
    try {
        await connection.beginTransaction()
        await connection.execute(`UPDATE tasks
            SET user_id = ?, title = ?, description = ?, due_at = ?, status = ?, started_at = ?, completed_at = ? WHERE id = ?`,
        [userId, title, description, dueAt, status, startedAt, completedAt, taskId])
        if (changes.user_id !== undefined && changes.user_id !== existing.user_id) await addEvent(connection, taskId, 'reassigned', { from: existing.user_id, to: changes.user_id })
        if (status !== existing.status) await addEvent(connection, taskId, 'status_changed', { from: existing.status, to: status })
        if (status === 'completed' && !existing.completed_at) await addEvent(connection, taskId, 'completed')
        await connection.commit()
    } catch (error) {
        await connection.rollback()
        throw error
    } finally { connection.release() }
    return { task: await getTask(mysqlClient, taskId) }
}

export async function listTaskEvents(mysqlClient, taskId) {
    const [rows] = await mysqlClient.execute('SELECT * FROM task_events WHERE task_id = ? ORDER BY id', [taskId])
    return rows
}
