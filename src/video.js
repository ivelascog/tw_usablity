import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

const videoFile = new URL('../public/media/introduction-1080p.mp4', import.meta.url)

export async function sendIntroductionVideo(request, reply) {
    return sendVideo(request, reply, videoFile)
}

export async function sendAdditionalVideo(request, reply) {
    return sendVideo(request, reply, new URL('../public/media/additional-video.mp4', import.meta.url))
}

async function sendVideo(request, reply, videoFile) {
    let size
    try {
        const metadata = await stat(videoFile)
        size = metadata.size
    } catch (error) {
        if (error.code === 'ENOENT') return reply.code(404).send({ error: 'Video not found' })
        throw error
    }
    reply.type('video/mp4').header('Accept-Ranges', 'bytes')
    const range = request.headers.range
    let start = 0
    let end = size - 1
    if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (!match || (!match[1] && !match[2])) {
            return reply.code(416).header('Content-Range', `bytes */${size}`).send()
        }
        if (match[1]) {
            start = Number(match[1])
            if (match[2]) end = Math.min(Number(match[2]), size - 1)
        } else {
            start = Math.max(0, size - Number(match[2]))
        }
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
            return reply.code(416).header('Content-Range', `bytes */${size}`).send()
        }
        reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`)
    }
    reply.header('Content-Length', end - start + 1)
    return reply.send(createReadStream(videoFile, { start, end }))
}
