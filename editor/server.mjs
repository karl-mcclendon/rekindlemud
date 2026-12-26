import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { validateMap } from '../web/world.ts'

const file = resolve(process.env.REKINDLEMUD_WORLD || 'data/world.json')
const port = Number(process.env.REKINDLEMUD_EDITOR_PORT || 4100)
const host = '127.0.0.1'
const hash = (text) => '"' + createHash('sha256').update(text).digest('hex') + '"'

function worldText(text) {
  const { heights, ...map } = validateMap(JSON.parse(text))
  const json = JSON.stringify(map, null, 2)
  if (!heights) return json + '\n'
  const rows = heights.map(row => JSON.stringify(row)).join(',\n    ')
  return json.slice(0, -2) + ',\n  "heights": [\n    ' + rows + '\n  ]\n}\n'
}

const build = promisify(execFile)

async function playtest(editorPort) {
  await build('make', ['playtest'])
  const child = spawn(resolve('target/debug/examples/playtest'), {
    env: { ...process.env, REKINDLEMUD_EDITOR_PORT: String(editorPort) },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  return new Promise((ready, reject) => {
    child.once('error', reject)
    child.once('close', () => reject(new Error('Playtest process stopped.')))
    createInterface({ input: child.stdout }).once('line', (address) => {
      const url = new URL('/playtest', address)
      url.protocol = 'ws:'
      ready(url.href)
    })
  })
}

async function world(req, res, next) {
  if (req.url !== '/world' && req.url !== '/playtest') return next()
  const reply = (status, message) => {
    res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
    res.end(message)
  }
  const sameOrigin = req.headers.origin === 'http://' + req.headers.host
  if (req.url === '/playtest') {
    if (req.method !== 'POST' || !sameOrigin)
      return reply(403, 'Start Game from the local editor.')
    try {
      return reply(200, await playtest(req.socket.localPort))
    } catch (error) {
      console.error(error)
      return reply(503, 'Cannot start Game. Run make playtest and try again.')
    }
  }
  try {
    if (req.method === 'GET') {
      const text = readFileSync(file, 'utf8')
      const world = worldText(text)
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ETag: hash(text),
      })
      return res.end(world)
    }
    if (req.method !== 'PUT') return reply(405, 'Use GET or PUT.')
    if (!sameOrigin || req.headers['content-type'] !== 'application/json')
      return reply(403, 'Save from the local editor.')
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 8 * 1024 * 1024) return reply(413, 'Map too large.')
    }
    const text = worldText(body)
    if (hash(readFileSync(file)) !== req.headers['if-match'])
      return reply(409, 'World changed on disk. Reload before saving.')
    const temp = file + '.' + process.pid + '.tmp'
    writeFileSync(temp, text, { flag: 'wx' })
    renameSync(temp, file)
    res.setHeader('ETag', hash(text))
    reply(200, 'Saved.')
  } catch (error) {
    reply(error.code ? 500 : 400, error.message)
  }
}

const server = await createServer({
  configFile: false,
  root: 'editor',
  cacheDir: resolve('node_modules/.vite/editor'),
  optimizeDeps: { include: ['three/webgpu', 'three/tsl'] },
  publicDir: '../web/public',
  server: {
    host,
    port,
    strictPort: true,
    cors: false,
    hmr: false,
    fs: {
      allow: [
        resolve('editor'), resolve('web'), resolve('node_modules'),
        resolve('data/crafting.json'), resolve('data/market.json'), resolve('data/clothing.json'),
      ],
    },
  },
  plugins: [
    {
      name: 'world-file',
      configureServer(vite) {
        vite.middlewares.use(world)
      },
    },
  ],
})
await server.listen()
server.printUrls()
