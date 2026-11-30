/**
 * House rule 3 (Front architecture rules): every request is consumed through a
 * query factory that lives beside it, with the keys declared next to the
 * factory. A view calls `useQuery(getSessionQuery())`; it never builds an
 * options literal, a key string or a queryFn inline.
 *
 * The rule looks at the first argument of the hooks: it must be a call to a
 * function this file imported, and that function must not itself be TanStack's
 * options builder — `useQuery(queryOptions({queryKey: ['inline'], …}))` is the
 * same inline literal behind one more call.
 */
const HOOKS = new Set(['useQuery', 'useMutation', 'useInfiniteQuery', 'useSuspenseQuery']);
/** The library's own builders: an "imported function" that merely wraps the literal. */
const OPTIONS_BUILDERS = new Set(['queryOptions', 'mutationOptions', 'infiniteQueryOptions']);
/** Where those builders come from: a local factory may never be one of its exports. */
const LIBRARY = '@tanstack/react-query';

const plugin = {
  meta: { name: 'robotyard-factory' },
  rules: {
    'factory-fed-query': {
      create(context) {
        const imported = new Map();
        return {
          ImportDeclaration(node) {
            for (const specifier of node.specifiers) imported.set(specifier.local.name, node.source.value);
          },
          CallExpression(node) {
            const callee = node.callee;
            if (callee.type !== 'Identifier' || !HOOKS.has(callee.name)) return;
            const first = node.arguments[0];
            let fed = false;
            if (first !== undefined && first.type === 'CallExpression') {
              if (first.callee.type === 'MemberExpression') fed = true;
              if (first.callee.type === 'Identifier') {
                const name = first.callee.name;
                fed = imported.has(name) && imported.get(name) !== LIBRARY && !OPTIONS_BUILDERS.has(name);
              }
            }
            if (!fed) {
              context.report({
                node,
                message: `${callee.name} must be fed by an imported query factory (queryOptions/mutationOptions beside its request)`,
              });
            }
          },
        };
      },
    },
  },
};

export default plugin;
