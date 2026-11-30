/**
 * House rule 4 (Front architecture rules, RobotYard slice family 1): TanStack
 * Query is the only browser data path. A request belongs to the API segment of
 * the slice that owns it — `pages/<page>/api/<use-case>.ts` — or to the shared
 * client base, `shared/api/`. A `fetch` anywhere else is a second data path.
 *
 * The request is recognised wherever it hides: the bare `fetch`, a member call
 * (`globalThis.fetch`, `window['fetch']`) and a local alias of any of those
 * (`const send = globalThis['fetch']; send(…)`). Nothing is matched by name
 * alone, so renaming the function does not rename the data path.
 *
 * The one permitted exception is the mission stream: it is opened and torn down
 * by a dedicated subscription hook that hands events to the query cache, not
 * parsed in a view. A second `EventSource` is a second stream, so it is
 * reported too.
 *
 * Placeholder paths in a fixture are still paths: the check runs on the file
 * name, not on whether the file exists.
 */
const ALLOWED = /(?:^|\/)(?:shared\/api|api)\//;
/** A dedicated subscription hook, by the name the slice gives it. */
const STREAM_HOOK = /(?:^|\/)use-[a-z0-9-]+-stream\.[cm]?[jt]sx?$/;

function allowed(filename) {
  return ALLOWED.test(filename.replaceAll('\\', '/'));
}

function streamHook(filename) {
  return STREAM_HOOK.test(filename.replaceAll('\\', '/'));
}

/** Whether an expression designates the platform's `fetch`, however it is spelled. */
function isFetchReference(node) {
  if (node === undefined || node === null) return false;
  if (node.type === 'Identifier') return node.name === 'fetch';
  if (node.type === 'MemberExpression') {
    const property = node.property;
    if (!node.computed) return property.type === 'Identifier' && property.name === 'fetch';
    return (property.type === 'Literal' || property.type === 'StringLiteral') && property.value === 'fetch';
  }
  if (node.type === 'ChainExpression') return isFetchReference(node.expression);
  return false;
}

const plugin = {
  meta: { name: 'robotyard-api-only' },
  rules: {
    'no-fetch-outside-api': {
      create(context) {
        const filename = context.filename ?? '';
        if (allowed(filename)) return {};
        const aliases = new Set();
        const report = (node, name) =>
          context.report({
            node,
            message: `${name} outside an api/ segment: a request belongs to pages/<page>/api/ or to the shared/api/ client base`,
          });
        return {
          VariableDeclarator(node) {
            if (node.id.type !== 'Identifier') return;
            if (isFetchReference(node.init)) aliases.add(node.id.name);
            if (node.id.type === 'Identifier' && node.init?.type === 'CallExpression') {
              const callee = node.init.callee;
              const name = callee.type === 'Identifier' ? aliases.has(callee.name) : isFetchReference(callee);
              if (name) aliases.add(node.id.name);
            }
          },
          AssignmentExpression(node) {
            if (node.left.type === 'Identifier' && isFetchReference(node.right)) aliases.add(node.left.name);
          },
          CallExpression(node) {
            if (isFetchReference(node.callee)) report(node.callee, 'fetch');
            if (node.callee.type === 'Identifier' && aliases.has(node.callee.name)) report(node.callee, 'fetch');
          },
          NewExpression(node) {
            if (node.callee.type === 'Identifier' && node.callee.name === 'XMLHttpRequest') {
              report(node.callee, 'XMLHttpRequest');
            }
          },
        };
      },
    },
    'no-stream-outside-hook': {
      create(context) {
        const filename = context.filename ?? '';
        if (streamHook(filename)) return {};
        // `EventSource` and every qualified spelling of it (`window.EventSource`).
        const isStream = (node) => node?.type === 'Identifier'
          ? node.name === 'EventSource'
          : node?.type === 'MemberExpression'
            && (node.computed
              ? (node.property.type === 'Literal' || node.property.type === 'StringLiteral') && node.property.value === 'EventSource'
              : node.property.type === 'Identifier' && node.property.name === 'EventSource');
        return {
          NewExpression(node) {
            if (!isStream(node.callee)) return;
            context.report({
              node,
              message: 'EventSource outside a dedicated `use-*-stream` subscription hook: the stream hands its events to the query cache, never to a view',
            });
          },
        };
      },
    },
  },
};

export default plugin;
