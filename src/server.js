// ESM
import Fastify from 'fastify'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { databasePlugin } from './database.js'
import routes from './routes.js'
const httpsEnabled = process.env.HTTPS_ENABLED !== 'false'
/**
 * @type {import('fastify').FastifyInstance} Instance of Fastify
 */
const fastify = Fastify({
    logger: true,
    ...(httpsEnabled ? {
        https: {
            key: readFileSync(process.env.TLS_KEY_PATH ?? resolve(process.env.CERT_DIRECTORY ?? '/cert', process.env.TLS_KEY_FILE ?? 'privkey.pem')),
            cert: readFileSync(process.env.TLS_CERT_PATH ?? resolve(process.env.CERT_DIRECTORY ?? '/cert', process.env.TLS_CERT_FILE ?? 'fullchain.pem')),
            minVersion: 'TLSv1.2'
        }
    } : {})
})

if (httpsEnabled) {
    fastify.addHook('onSend', async (_request, reply, payload) => {
        reply.header('Strict-Transport-Security', 'max-age=31536000')
        return payload
    })
}

fastify.register(databasePlugin)
fastify.register(routes)

const port = Number(process.env.PORT ?? process.env.APP_PORT ?? 3000)
const host = process.env.HOST ?? '0.0.0.0'

fastify.listen({ port, host }, function (err, address) {
    if (err) {
        fastify.log.error(err)
        process.exit(1)
    }
    // Server is now listening on ${address}
})
