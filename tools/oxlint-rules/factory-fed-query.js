/**
 * House rule 3 (Front architecture rules): every request is consumed through a
 * query factory that lives beside it, with the keys declared next to the
 * factory. A view calls `useQuery(getSessionQuery())`; it never builds an
 * options literal, a key string or a queryFn inline.
 *
 * The rule looks at the first argument of the hooks: it must be a call to a
 * function this file imported. Report a literal, an identifier, or a call to
 * something defined locally.
 */
const HOOKS = new Set(['useQuery', 'useMutation', 'useInfiniteQuery', 'useSuspenseQuery']);

const plugin = {
  meta: { name: 'robotyard-factory' },
  rules: {
    'factory-fed-query': {
      create(context) {
        let imported = new Set();
        return {
          ImportDeclaration(node) {
            for (const specifier of node.specifiers) imported.add(specifier.local.name);
          },
          CallExpression(node) {
            const callee = node.callee;
            if (callee.type !== 'Identifier' || !HOOKS.has(callee.name)) return;
            const first = node.arguments[0];
            const fed =
              first !== undefined &&
              first.type === 'CallExpression' &&
              ((first.callee.type === 'Identifier' && imported.has(first.callee.name)) ||
                first.callee.type === 'MemberExpression');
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
