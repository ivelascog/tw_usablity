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

const schema = `
    CREATE TABLE IF NOT EXISTS study_participants (
        participant_token CHAR(36) PRIMARY KEY,
        prolific_pid VARCHAR(191) NOT NULL,
        study_id VARCHAR(191) NOT NULL,
        session_id VARCHAR(191) NOT NULL,
        first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_study_participant_session (prolific_pid, study_id, session_id)
    );
    CREATE TABLE IF NOT EXISTS study_task_attempts (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        participant_token CHAR(36) NOT NULL,
        task_number TINYINT UNSIGNED NOT NULL,
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at DATETIME NULL,
        completion_seconds INT UNSIGNED NULL,
        response JSON NULL,
        comments TEXT NULL,
        confidence TINYINT UNSIGNED NULL,
        difficulty TINYINT UNSIGNED NULL,
        believes_correct BOOLEAN NULL,
        final_status JSON NULL,
        UNIQUE KEY uq_study_task_attempt (participant_token, task_number),
        CONSTRAINT fk_study_task_attempt_participant FOREIGN KEY (participant_token) REFERENCES study_participants(participant_token) ON DELETE CASCADE,
        INDEX idx_study_task_participant (participant_token, task_number)
    );
    CREATE TABLE IF NOT EXISTS study_task_interactions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        task_attempt_id BIGINT UNSIGNED NOT NULL,
        interaction_type VARCHAR(64) NOT NULL,
        elapsed_ms INT UNSIGNED NOT NULL,
        payload JSON NULL,
        widget_state JSON NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_study_task_interaction_attempt FOREIGN KEY (task_attempt_id) REFERENCES study_task_attempts(id) ON DELETE CASCADE,
        INDEX idx_study_task_interactions_attempt (task_attempt_id, id)
    );
`

const questionnaireSchema = `CREATE TABLE IF NOT EXISTS study_final_questionnaires (
    participant_token CHAR(36) PRIMARY KEY,
    understood_purpose TINYINT UNSIGNED NOT NULL,
    understood_semantics TINYINT UNSIGNED NOT NULL,
    understood_aggregation TINYINT UNSIGNED NOT NULL,
    understood_groups TINYINT UNSIGNED NOT NULL,
    pattern_reuse TINYINT UNSIGNED NOT NULL,
    easy_to_learn TINYINT UNSIGNED NOT NULL,
    without_assistance TINYINT UNSIGNED NOT NULL,
    confident_other_dataset TINYINT UNSIGNED NOT NULL,
    most_confusing TEXT NOT NULL,
    most_useful TEXT NOT NULL,
    improvements TEXT NOT NULL,
    submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_final_questionnaire_participant FOREIGN KEY (participant_token)
        REFERENCES study_participants(participant_token) ON DELETE CASCADE
)`

export async function createFinalQuestionnaireTable(mysqlClient) {
    await mysqlClient.query(questionnaireSchema)
}

export async function saveFinalQuestionnaire(mysqlClient, { participantToken }, questionnaire) {
    const ratingFields = ['understood_purpose', 'understood_semantics', 'understood_aggregation',
        'understood_groups', 'pattern_reuse', 'easy_to_learn', 'without_assistance', 'confident_other_dataset']
    const fields = [...ratingFields, 'most_confusing', 'most_useful', 'improvements']
    await mysqlClient.execute(
        `INSERT INTO study_final_questionnaires (participant_token, ${fields.join(', ')})
         VALUES (${Array.from({ length: fields.length + 1 }, () => '?').join(', ')})
         ON DUPLICATE KEY UPDATE participant_token = VALUES(participant_token)`,
        [participantToken, ...fields.map(field => questionnaire[field])]
    )
}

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

function administrativeConnectionOptions(options) {
    const administrativePassword = process.env.MYSQL_ADMIN_PASSWORD ?? process.env.MYSQL_ROOT_PASSWORD
    return {
        host: options.host,
        port: options.port,
        user: process.env.MYSQL_ADMIN_USER ?? (administrativePassword === undefined ? options.user : 'root'),
        password: administrativePassword ?? options.password
    }
}

async function ensureDatabase(options, administrativeOptions) {
    try {
        const connection = await createConnection(options)
        await connection.end()
        return
    } catch (error) {
        if (!['ER_BAD_DB_ERROR', 'ER_DBACCESS_DENIED_ERROR'].includes(error.code)) throw error
    }

    const connection = await createConnection({
        ...administrativeOptions
    })
    try {
        // El identificador se escapa para no interpolar valores sin validar en SQL.
        const databaseName = options.database.replaceAll('`', '``')
        await connection.query(`CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
        const [accounts] = await connection.execute('SELECT Host FROM mysql.user WHERE User = ?', [options.user])
        const escapedUser = options.user.replaceAll('`', '``')
        for (const account of accounts) {
            const escapedHost = account.Host.replaceAll('`', '``')
            await connection.query(`GRANT ALL PRIVILEGES ON \`${databaseName}\`.* TO \`${escapedUser}\`@\`${escapedHost}\``)
        }
    } finally {
        await connection.end()
    }
}

/** Vacía el esquema del estudio conservando la base y sus permisos. */
async function resetStudySchema(mysqlClient) {
    await mysqlClient.query('DROP TABLE IF EXISTS study_final_questionnaires, study_task_interactions, study_task_attempts, study_participants')
}

export const databasePlugin = fastifyPlugin(async function databasePlugin(fastify) {
    const options = connectionOptions()
    const administrativeOptions = administrativeConnectionOptions(options)
    await ensureDatabase(options, administrativeOptions)
    fastify.register(mysql, {
        promise: true,
        ...options,
        waitForConnections: true,
        connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT ?? 10)
    })
    fastify.addHook('onReady', async () => {
        if (process.env.RESET_DATABASE_ON_START !== 'false') await resetStudySchema(fastify.mysql)
        for (const statement of schema.split(';').map(sql => sql.trim()).filter(Boolean)) {
            await fastify.mysql.query(statement)
        }
        await createFinalQuestionnaireTable(fastify.mysql)
    })
})

export async function createParticipantSession(mysqlClient, { participantToken, prolificPid, studyId, sessionId }) {
    await mysqlClient.execute(
        `INSERT INTO study_participants (participant_token, prolific_pid, study_id, session_id)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE last_seen_at = CURRENT_TIMESTAMP`,
        [participantToken, prolificPid.trim(), studyId.trim(), sessionId.trim()]
    )
    const [rows] = await mysqlClient.execute(
        `SELECT participant_token, prolific_pid, study_id, session_id FROM study_participants
         WHERE prolific_pid = ? AND study_id = ? AND session_id = ?`,
        [prolificPid.trim(), studyId.trim(), sessionId.trim()]
    )
    return rows[0]
}

export async function findParticipantSession(mysqlClient, participantToken) {
    const [rows] = await mysqlClient.execute(
        `SELECT participant_token, prolific_pid, study_id, session_id FROM study_participants WHERE participant_token = ?`,
        [participantToken]
    )
    return rows[0]
        ? { participantToken: rows[0].participant_token, prolificPid: rows[0].prolific_pid, studyId: rows[0].study_id, sessionId: rows[0].session_id }
        : null
}

async function getOrCreateTaskAttempt(mysqlClient, { participantToken, taskNumber }) {
    const [result] = await mysqlClient.execute(
        `INSERT INTO study_task_attempts (participant_token, task_number)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
        [participantToken, taskNumber]
    )
    return result.insertId
}

export async function addTaskInteraction(mysqlClient, participant, { taskNumber, interactionType, elapsedMs, payload, widgetState }) {
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    await mysqlClient.execute(
        `INSERT INTO study_task_interactions (task_attempt_id, interaction_type, elapsed_ms, payload, widget_state)
         VALUES (?, ?, ?, ?, ?)`,
        [taskAttemptId, interactionType, elapsedMs, JSON.stringify(payload), JSON.stringify(widgetState ?? null)]
    )
}

export async function addTaskInteractions(mysqlClient, participant, { taskNumber, interactions }) {
    if (interactions.length === 0) return
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    const placeholders = interactions.map(() => '(?, ?, ?, ?, ?)').join(', ')
    const values = interactions.flatMap(({ interactionType, elapsedMs, payload, widgetState }) => [
        taskAttemptId,
        interactionType,
        elapsedMs,
        JSON.stringify(payload ?? null),
        JSON.stringify(widgetState ?? null)
    ])
    await mysqlClient.execute(
        `INSERT INTO study_task_interactions (task_attempt_id, interaction_type, elapsed_ms, payload, widget_state)
         VALUES ${placeholders}`,
        values
    )
}

export async function completeTaskAttempt(mysqlClient, participant, {
    taskNumber,
    completionSeconds,
    response,
    confidence,
    difficulty,
    believesCorrect,
    comments,
    finalStatus
}) {
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    await mysqlClient.execute(
        `UPDATE study_task_attempts
         SET completed_at = CURRENT_TIMESTAMP, completion_seconds = ?, response = ?, confidence = ?,
             difficulty = ?, believes_correct = ?, comments = ?, final_status = ?
         WHERE id = ?`,
        [completionSeconds, JSON.stringify(response), confidence, difficulty, believesCorrect, comments, JSON.stringify(finalStatus), taskAttemptId]
    )
}

export async function getStudyTaskProgress(mysqlClient, { participantToken }) {
    const [rows] = await mysqlClient.execute(
        `SELECT task_number FROM study_task_attempts
         WHERE participant_token = ? AND completed_at IS NOT NULL
         ORDER BY task_number`,
        [participantToken]
    )
    const completedTaskNumbers = rows.map(row => row.task_number)
    const nextTaskNumber = Array.from({ length: 9 }, (_, index) => index + 1)
        .find(taskNumber => !completedTaskNumbers.includes(taskNumber)) ?? null
    const [questionnaires] = await mysqlClient.execute(
        'SELECT participant_token FROM study_final_questionnaires WHERE participant_token = ?', [participantToken]
    )
    return { completedTaskNumbers, nextTaskNumber, questionnaireCompleted: questionnaires.length > 0 }
}
