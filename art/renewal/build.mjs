import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const here = new URL('./', import.meta.url)
const output = new URL('../../.local/renewal/', here)
const local = path => fileURLToPath(new URL(path, here))
const bundle = await build({
  absWorkingDir: local('.'),
  entryPoints: ['scene.js'],
  bundle: true,
  write: false,
  minify: true,
  plugins: [{
    name: 'renewal',
    setup(builder) {
      builder.onResolve({ filter: /\.wgsl\?raw$/ }, ({path}) =>
        ({path: local('../../web/town/' + path)}))
      builder.onLoad({ filter: /\.wgsl$/ }, async ({path}) =>
        ({contents: await readFile(path, 'utf8'), loader: 'text'}))
    },
  }],
})
const html = await readFile(local('template.html'), 'utf8')
await mkdir(output, {recursive:true})
await writeFile(new URL('index.html', output), html.replace('<script src="scene.js"></script>',
  () => '<script>' + bundle.outputFiles[0].text.replaceAll('</script', '<\\/script') + '</script>'))
