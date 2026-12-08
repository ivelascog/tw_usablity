import mysql from '@fastify/mysql'
import fastifyPlugin from 'fastify-plugin'
import './environment.js'
import { createConnection } from 'mysql2/promise'
import { nextStudyPage } from './study-flow.js'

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
    CREATE TABLE IF NOT EXISTS study_demographics (
        participant_token CHAR(36) PRIMARY KEY,
        age TINYINT UNSIGNED NOT NULL,
        gender VARCHAR(100) NOT NULL,
        education VARCHAR(64) NOT NULL,
        computer_science VARCHAR(32) NOT NULL,
        visualization_familiarity VARCHAR(32) NOT NULL,
        submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_study_demographics_participant FOREIGN KEY (participant_token)
            REFERENCES study_participants(participant_token) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS study_consents (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        participant_token CHAR(36) NOT NULL,
        document_version CHAR(64) NOT NULL,
        decision ENUM('accepted', 'declined') NOT NULL,
        confirmations JSON NOT NULL,
        recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_study_consent_participant FOREIGN KEY (participant_token) REFERENCES study_participants(participant_token) ON DELETE CASCADE,
        INDEX idx_study_consent_participant (participant_token, id)
    );
    CREATE TABLE IF NOT EXISTS study_checks (
        participant_token CHAR(36) NOT NULL,
        check_key VARCHAR(32) NOT NULL,
        answer JSON NULL,
        is_correct BOOLEAN NULL,
        completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (participant_token, check_key),
        CONSTRAINT fk_study_check_participant FOREIGN KEY (participant_token) REFERENCES study_participants(participant_token) ON DELETE CASCADE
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
    pattern_inversion TINYINT UNSIGNED NULL,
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
    const [columns] = await mysqlClient.query("SHOW COLUMNS FROM study_final_questionnaires WHERE Field = 'pattern_inversion'")
    if (columns.length === 0) {
        try {
            await mysqlClient.query('ALTER TABLE study_final_questionnaires ADD COLUMN pattern_inversion TINYINT UNSIGNED NULL AFTER pattern_reuse')
        } catch (error) {
            // Another app instance may have added the column after the schema check.
            if (error.code !== 'ER_DUP_FIELDNAME') throw error
        }
    }
    await mysqlClient.query('UPDATE study_final_questionnaires SET pattern_inversion = pattern_reuse WHERE pattern_inversion IS NULL')
}

export const finalQuestionnaireRatingFields = [
    'understood_purpose', 'understood_semantics', 'understood_aggregation', 'understood_groups',
    'pattern_reuse', 'pattern_inversion', 'easy_to_learn', 'without_assistance', 'confident_other_dataset'
]

export async function getStudyCompletionSeconds(mysqlClient, { participantToken }) {
    const [rows] = await mysqlClient.execute(
        `SELECT TIMESTAMPDIFF(SECOND, p.first_seen_at, q.submitted_at) AS total_seconds
         FROM study_participants p
         JOIN study_final_questionnaires q ON q.participant_token = p.participant_token
         WHERE p.participant_token = ?`,
        [participantToken]
    )
    if (!rows.length) throw new Error('The study has not been completed.')
    return Number(rows[0].total_seconds)
}

export async function saveFinalQuestionnaire(mysqlClient, { participantToken }, questionnaire) {
    const fields = [...finalQuestionnaireRatingFields, 'most_confusing', 'most_useful', 'improvements']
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
    await mysqlClient.query('DROP TABLE IF EXISTS study_final_questionnaires, study_task_interactions, study_task_attempts, study_demographics, study_checks, study_consents, study_participants')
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
        if (process.env.RESET_DATABASE_ON_START === 'true') await resetStudySchema(fastify.mysql)
        for (const statement of schema.split(';').map(sql => sql.trim()).filter(Boolean)) {
            await fastify.mysql.query(statement)
        }
        await createFinalQuestionnaireTable(fastify.mysql)
    })
})

export async function getDemographics(mysqlClient, { participantToken }) {
    const [rows] = await mysqlClient.execute(
        'SELECT age, gender, education, computer_science, visualization_familiarity FROM study_demographics WHERE participant_token = ?',
        [participantToken]
    )
    return rows[0] ?? null
}

export async function saveDemographics(mysqlClient, { participantToken }, demographics) {
    const fields = ['age', 'gender', 'education', 'computer_science', 'visualization_familiarity']
    await mysqlClient.execute(
        `INSERT INTO study_demographics (participant_token, ${fields.join(', ')})
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE ${fields.map(field => `${field} = VALUES(${field})`).join(', ')}`,
        [participantToken, ...fields.map(field => demographics[field])]
    )
}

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

export async function hasStudyConsent(mysqlClient, { participantToken }) {
    const [rows] = await mysqlClient.execute(
        'SELECT decision FROM study_consents WHERE participant_token = ? ORDER BY id DESC LIMIT 1',
        [participantToken]
    )
    return rows[0]?.decision === 'accepted'
}

export async function saveStudyConsent(mysqlClient, { participantToken }, { version, decision, confirmations }) {
    await mysqlClient.execute(
        `INSERT INTO study_consents (participant_token, document_version, decision, confirmations)
         VALUES (?, ?, ?, ?)`,
        [participantToken, version, decision, JSON.stringify(confirmations)]
    )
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

export async function getTaskAnswer(mysqlClient, { participantToken }, taskNumber) {
    const [rows] = await mysqlClient.execute(
        `SELECT completion_seconds, response, final_status FROM study_task_attempts
         WHERE participant_token = ? AND task_number = ? AND completed_at IS NULL AND completion_seconds IS NOT NULL`,
        [participantToken, taskNumber]
    )
    if (!rows[0]) return null
    const parseJson = value => typeof value === 'string' ? JSON.parse(value) : value
    const response = parseJson(rows[0].response)
    return {
        completionSeconds: rows[0].completion_seconds,
        answers: Array.isArray(response) ? response : [response],
        finalResult: parseJson(rows[0].final_status)
    }
}

export async function saveTaskAnswer(mysqlClient, participant, { taskNumber, completionSeconds, answers, finalResult, debugMode }) {
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    await mysqlClient.execute(
        `UPDATE study_task_attempts
         SET started_at = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND), completed_at = NULL,
             completion_seconds = ?, response = ?, final_status = ?,
             confidence = NULL, difficulty = NULL, believes_correct = NULL, comments = NULL
         WHERE id = ? AND (completion_seconds IS NULL OR (completed_at IS NOT NULL AND ?))`,
        [completionSeconds, completionSeconds, JSON.stringify(answers.length === 1 ? answers[0] : answers),
            JSON.stringify(finalResult), taskAttemptId, debugMode]
    )
}

export async function completeTaskAttempt(mysqlClient, participant, {
    taskNumber,
    confidence,
    difficulty,
    believesCorrect,
    comments
}) {
    const taskAttemptId = await getOrCreateTaskAttempt(mysqlClient, { ...participant, taskNumber })
    await mysqlClient.execute(
        `UPDATE study_task_attempts
         SET completed_at = CURRENT_TIMESTAMP, confidence = ?,
             difficulty = ?, believes_correct = ?, comments = ?
         WHERE id = ? AND completion_seconds IS NOT NULL AND completed_at IS NULL`,
        [confidence, difficulty, believesCorrect, comments, taskAttemptId]
    )
}

export async function saveStudyCheck(mysqlClient, { participantToken }, { key, answer, isCorrect }) {
    await mysqlClient.execute(
        `INSERT INTO study_checks (participant_token, check_key, answer, is_correct)
         VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE check_key = VALUES(check_key)`,
        [participantToken, key, answer === null ? null : JSON.stringify(answer), isCorrect]
    )
}

export async function getStudyCheckOutcome(mysqlClient, { participantToken }, key) {
    const [rows] = await mysqlClient.execute(
        'SELECT is_correct FROM study_checks WHERE participant_token = ? AND check_key IN (?)',
        [participantToken, key]
    )
    return rows.length ? Boolean(rows[0].is_correct) : null
}

export async function getStudyCheckAttempts(mysqlClient, { participantToken }, key, maxAttempts) {
    const keys = Array.from({ length: maxAttempts }, (_, i) => `${key}-attempt-${i + 1}`)
    const [rows] = await mysqlClient.execute(
        `SELECT check_key, answer, is_correct FROM study_checks
         WHERE participant_token = ? AND check_key IN (${keys.map(() => '?').join(', ')}) ORDER BY check_key`,
        [participantToken, ...keys]
    )
    return rows.map(row => {
        let answer = row.answer
        if (typeof answer === 'string') {
            // mysql2 normally decodes JSON; jsonStrings mode returns JSON text.
            try {
                answer = JSON.parse(answer)
            } catch (error) {
                if (!(error instanceof SyntaxError)) throw error
                // A plain choice such as "all-stations" is already decoded.
            }
        }
        return { ...row, answer }
    })
}

export async function saveStudyCheckAttempt(mysqlClient, participant, { key, answer, isCorrect, attempt, maxAttempts }) {
    let attempts = await getStudyCheckAttempts(mysqlClient, participant, key, maxAttempts)
    // The numbered unique key makes retries and concurrent submissions idempotent.
    if (!attempts.some(row => Boolean(row.is_correct)) && attempts.length < maxAttempts && attempt === attempts.length + 1) {
        await saveStudyCheck(mysqlClient, participant, { key: `${key}-attempt-${attempt}`, answer, isCorrect })
        attempts = await getStudyCheckAttempts(mysqlClient, participant, key, maxAttempts)
    }
    await finalizeStudyCheck(mysqlClient, participant, key, maxAttempts, attempts)
    return attempts
}

export async function finalizeStudyCheck(mysqlClient, participant, key, maxAttempts, attempts) {
    const correctAttempt = attempts.find(row => Boolean(row.is_correct))
    if (!correctAttempt && attempts.length < maxAttempts) return
    const last = correctAttempt ?? attempts.at(-1)
    await saveStudyCheck(mysqlClient, participant, { key, answer: last.answer, isCorrect: Boolean(correctAttempt) })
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
    const [checks] = await mysqlClient.execute('SELECT check_key, is_correct FROM study_checks WHERE participant_token = ?', [participantToken])
    const completedChecks = checks.filter(row => !row.check_key.includes('-attempt-') &&
        row.is_correct !== false && row.is_correct !== 0)
        .map(row => row.check_key)
    const progress = { completedTaskNumbers, nextTaskNumber, completedChecks, questionnaireCompleted: questionnaires.length > 0 }
    return { ...progress, nextPage: nextStudyPage(progress) }
}
