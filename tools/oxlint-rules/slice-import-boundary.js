/**
 * House rule 1 and 2 (Front architecture rules): a slice reaches another slice
 * only through that slice's public `index.ts`. A view that imports
 * `../../bots/api/send-message.ts` has taken a request out of its owner; the
 * import must name `../bots/index.ts` (or a re-export declared there).
 *
 * Slices are the directories under a `pages/` folder. Relative imports are
 * resolved against the importing file; anything that leaves the slice must land
 * on `pages/<other-slice>/index.ts`, `index.tsx`, or the slice folder itself.
 *
 * The path handling is plain string work: a JS plugin runs in the linter's own
 * engine, not in Node.
 */
const SLICE = /(?:^|\/)pages\/([^/]+)\/(.*)$/;

function sliceOf(path) {
  const match = SLICE.exec(path);
  return match ? { slice: match[1], rest: match[2] } : null;
}

function dirOf(path) {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? '' : path.slice(0, cut);
}

/** Relative segments resolved and `.`/`..` folded, the way a bundler reads them. */
function resolvePath(from, relative) {
  const parts = `${dirOf(from)}/${relative}`.split('/');
  const stack = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

function isPublicEntry(rest) {
  return rest === 'index.ts' || rest === 'index.tsx' || rest === '';
}

const plugin = {
  meta: { name: 'robotyard-slices' },
  rules: {
    'slice-import-boundary': {
      create(context) {
        const filename = (context.filename ?? '').replaceAll('\\', '/');
        const own = sliceOf(filename);
        if (!own) return {};
        const check = (source) => {
          if (source.type !== 'Literal' || typeof source.value !== 'string') return;
          if (!source.value.startsWith('.')) return;
          const target = resolvePath(filename, source.value);
          const other = sliceOf(target);
          if (!other || other.slice === own.slice) return;
          if (isPublicEntry(other.rest)) return;
          context.report({
            node: source,
            message: `"${source.value}" reaches past the ${other.slice} slice's index.ts; import its public API instead`,
          });
        };
        return {
          ImportDeclaration(node) {
            check(node.source);
          },
          ExportNamedDeclaration(node) {
            if (node.source) check(node.source);
          },
          ExportAllDeclaration(node) {
            check(node.source);
          },
        };
      },
    },
  },
};

export default plugin;
