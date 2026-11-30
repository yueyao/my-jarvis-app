function isIndex(id) {
  const loop = id?.parent
  if (loop?.type !== 'VForExpression' || loop.left.at(-1) !== id) return false
  if (loop.left.length === 3) return true
  if (loop.left.length !== 2 || loop.right.type === 'ObjectExpression') return false
  // In a two-alias object iteration the second alias can be a stable property name.
  return (
    loop.right.type === 'ArrayExpression' ||
    loop.right.type === 'Literal' ||
    /^(?:i|idx|index|.*Index)$/.test(id.name)
  )
}

export const stableListKey = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { unstable: 'Use a stable item identity as the list key.' }
  },
  create(context) {
    return context.sourceCode.parserServices.defineTemplateBodyVisitor({
      VAttribute(node) {
        const isKey = node.directive ? node.key.argument?.name === 'key' : node.key.name === 'key'
        if (!isKey) return
        const onLoop = node.parent.attributes.some(
          (attr) => attr.directive && attr.key.name.name === 'for'
        )
        if (onLoop && (!node.directive || node.value?.expression?.type === 'Literal')) {
          context.report({ node, messageId: 'unstable' })
          return
        }
        for (const ref of node.value?.references ?? []) {
          if (isIndex(ref.variable?.id)) context.report({ node: ref.id, messageId: 'unstable' })
        }
      }
    })
  }
}
