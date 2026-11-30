import { isBuiltin } from 'node:module'
import { relative, resolve, sep } from 'node:path'
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'

const resolver = createTypeScriptImportResolver({
  project: 'tsconfig.json',
  extensions: ['.ts', '.vue', '.js', '.json', '.d.ts']
})
const layers = {
  renderer: ['renderer', 'shared'],
  preload: ['preload', 'shared'],
  main: ['main', 'core', 'shared'],
  core: ['core', 'shared'],
  shared: ['shared']
}
const browserPackages = new Set(['vue', 'pinia', 'zod'])

function externalAllowed(layer, id) {
  const name = id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0]
  if (layer === 'main') return true
  if (layer === 'core') return name !== 'electron'
  if (layer === 'preload') return id === 'electron'
  return layer === 'renderer' ? browserPackages.has(name) : name === 'zod'
}

export const layerImports = {
  meta: { type: 'problem', schema: [], messages: { denied: '{{layer}} cannot import {{name}}.' } },
  create(context) {
    const root = resolve('src')
    const layer = relative(root, context.filename).split(sep)[0]
    function check(node) {
      const id =
        node?.value ??
        (node?.type === 'TemplateLiteral' && !node.expressions.length
          ? node.quasis[0].value.cooked
          : null)
      if (typeof id !== 'string') {
        context.report({
          node,
          messageId: 'denied',
          data: { layer, name: 'a computed module path' }
        })
        return
      }
      const resolved = isBuiltin(id)
        ? { found: true, path: null }
        : resolver.resolve(id, context.filename)
      const target = resolved.path
      const external = !target || target.includes(sep + 'node_modules' + sep)
      const allowed =
        resolved.found &&
        (external
          ? externalAllowed(layer, id)
          : layers[layer].includes(relative(root, target).split(sep)[0]))
      if (!allowed) context.report({ node, messageId: 'denied', data: { layer, name: id } })
    }
    return {
      'ImportDeclaration, ExportNamedDeclaration[source], ExportAllDeclaration, ImportExpression'(
        node
      ) {
        check(node.source)
      },
      "CallExpression[callee.name='require'][arguments.length>0]"(node) {
        check(node.arguments[0])
      }
    }
  }
}
