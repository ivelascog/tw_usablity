// ESM
import Fastify from 'fastify'
import { databasePlugin } from './database.js'
import routes from './routes.js'
/**
 * @type {import('fastify').FastifyInstance} Instance of Fastify
 */
const fastify = Fastify({
    logger: true
})

fastify.register(databasePlugin)
fastify.register(routes)

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '0.0.0.0'

fastify.listen({ port, host }, function (err, address) {
    if (err) {
        fastify.log.error(err)
        process.exit(1)
    }
    // Server is now listening on ${address}
})
