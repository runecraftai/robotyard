/**
 * House rule 4 (Front architecture rules, RobotYard slice family 1): TanStack
 * Query is the only browser data path. A request belongs to the API segment of
 * the slice that owns it — `pages/<page>/api/<use-case>.ts` — or to the shared
 * client base, `shared/api/`. A `fetch` anywhere else is a second data path.
 *
 * Placeholder paths in a fixture are still paths: the check runs on the file
 * name, not on whether the file exists.
 */
const ALLOWED = /(?:^|\/)(?:shared\/api|api)\//;

function allowed(filename) {
  return ALLOWED.test(filename.replaceAll('\\', '/'));
}

const plugin = {
  meta: { name: 'robotyard-api-only' },
  rules: {
    'no-fetch-outside-api': {
      create(context) {
        const filename = context.filename ?? '';
        if (allowed(filename)) return {};
        const report = (node, name) =>
          context.report({
            node,
            message: `${name} outside an api/ segment: a request belongs to pages/<page>/api/ or to the shared/api/ client base`,
          });
        return {
          CallExpression(node) {
            const callee = node.callee;
            if (callee.type === 'Identifier' && callee.name === 'fetch') report(callee, 'fetch');
            if (
              callee.type === 'MemberExpression' &&
              callee.property.type === 'Identifier' &&
              callee.property.name === 'fetch'
            ) {
              report(callee, 'fetch');
            }
          },
          NewExpression(node) {
            if (node.callee.type === 'Identifier' && node.callee.name === 'XMLHttpRequest') {
              report(node.callee, 'XMLHttpRequest');
            }
          },
        };
      },
    },
  },
};

export default plugin;
