import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve, sep } from 'node:path';

interface BoundaryTarget {
  label: string;
  baseDir: string;
  aliasPrefix: string;
  srcRoot: string;
}

const ROOT = process.cwd();

const TARGETS: BoundaryTarget[] = [
  {
    label: 'Backend modules',
    baseDir: resolve(ROOT, 'apps/api/src/modules'),
    aliasPrefix: '@api/modules/',
    srcRoot: resolve(ROOT, 'apps/api/src'),
  },
  {
    label: 'Frontend features',
    baseDir: resolve(ROOT, 'apps/web/src/features'),
    aliasPrefix: '@/features/',
    srcRoot: resolve(ROOT, 'apps/web/src'),
  },
];

const IMPORT_REGEX = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function walkFiles(dir: string): string[] {
  let results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results = results.concat(walkFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      results.push(fullPath);
    }
  }
  return results;
}

const violations: string[] = [];

for (const target of TARGETS) {
  let files: string[] = [];
  try {
    files = walkFiles(target.baseDir);
  } catch {
    continue;
  }

  for (const file of files) {
    const relFromBase = relative(target.baseDir, file);
    const currentSlice = relFromBase.split(sep)[0];
    if (!currentSlice) continue;

    const content = readFileSync(file, 'utf8');
    for (const match of content.matchAll(IMPORT_REGEX)) {
      const specifier = match[1];
      if (!specifier) continue;

      // 1. Check alias imports like "@/modules/other/internal"
      if (specifier.startsWith(target.aliasPrefix)) {
        const rest = specifier.slice(target.aliasPrefix.length);
        const parts = rest.split('/');
        const importedSlice = parts[0];
        const subpath = parts.slice(1).join('/');

        if (
          importedSlice &&
          importedSlice !== currentSlice &&
          subpath !== '' &&
          subpath !== 'index' &&
          subpath !== 'index.ts'
        ) {
          violations.push(
            `[${target.label}] ${relative(ROOT, file)} imports internal path "${specifier}". Import from "${target.aliasPrefix}${importedSlice}" (public index.ts) instead.`,
          );
        }
      }

      // 2. Check relative imports crossing into another sibling slice's internals
      if (specifier.startsWith('.')) {
        const resolved = normalize(resolve(dirname(file), specifier));
        if (resolved.startsWith(target.baseDir + sep)) {
          const targetRel = relative(target.baseDir, resolved);
          const parts = targetRel.split(sep);
          const importedSlice = parts[0];
          const subpath = parts.slice(1).join('/');

          if (
            importedSlice &&
            importedSlice !== currentSlice &&
            subpath !== '' &&
            subpath !== 'index' &&
            subpath !== 'index.ts'
          ) {
            violations.push(
              `[${target.label}] ${relative(ROOT, file)} deep-imports sibling module via "${specifier}". Import its public index.ts instead.`,
            );
          }
        }
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Architecture boundary violations found:\n');
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.info('[check:arch] Module boundaries verified.');
