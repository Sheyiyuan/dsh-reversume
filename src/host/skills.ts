import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve, sep } from 'node:path';

/** Matches `@deepseek-ai/dsh-skill`'s `BUNDLED_SKILL_RANK` constant (600). */
export const BUNDLED_SKILL_RANK = 600;

/** Matches `@deepseek-ai/dsh-skill`'s `isSkillName` public kebab-case grammar. */
export function isSkillName(name: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
}

export const REVERSUME_SKILL_PROVIDER = 'dsh-reversume';

export const REVERSUME_SKILL_NAMES = [
  'reversume-advisor',
  'reversume-grill',
  'reversume-editor',
  'reversume-typst-author',
] as const;

export type ReversumeSkillName = (typeof REVERSUME_SKILL_NAMES)[number];

export interface SkillInvocationPolicy {
  readonly modelInvocable: boolean;
  readonly userInvocable: boolean;
}

export interface SkillResourceBase {
  readonly kind: 'directory';
  readonly path: string;
}

export interface SkillCandidate {
  readonly path?: string;
  readonly name: string;
  readonly description: string;
  readonly whenToUse?: string;
  readonly invocation: SkillInvocationPolicy;
  readonly source: 'bundled' | (string & {});
  readonly provider: string;
  readonly resourceBase?: SkillResourceBase;
  readonly rank: number;
  readonly locator: unknown;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SkillDefinition {
  readonly path?: string;
  readonly name: string;
  readonly description: string;
  readonly whenToUse?: string;
  readonly invocation: SkillInvocationPolicy;
  readonly source: 'bundled' | (string & {});
  readonly provider: string;
  readonly resourceBase?: SkillResourceBase;
  readonly content: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SkillLookupOptions {
  readonly cwd?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface SkillProvider {
  readonly name: string;
  readonly list: (options: SkillLookupOptions) => Promise<readonly SkillCandidate[]>;
  readonly get: (
    candidate: SkillCandidate,
    options: SkillLookupOptions,
  ) => Promise<SkillDefinition | undefined>;
}

export interface SkillProviderControl {
  readonly signal: AbortSignal;
  readonly invalidate: () => void;
}

export interface SkillRegistryLike {
  registerProvider?: (create: (control: SkillProviderControl) => SkillProvider) => () => void;
  register?: (
    skill: Omit<SkillDefinition, 'invocation' | 'provider'> & {
      readonly invocation?: SkillInvocationPolicy;
      readonly provider?: string;
    },
  ) => () => void;
}

export interface SkillsHostContext {
  skills?: SkillRegistryLike;
  get?: (name: string) => unknown;
}

export interface ParsedBundledSkill {
  readonly name: string;
  readonly description: string;
  readonly whenToUse?: string;
  readonly invocation: SkillInvocationPolicy;
  readonly content: string;
  readonly path: string;
  readonly directory: string;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'");
  }
  return trimmed;
}

function parseSimpleYamlFrontmatter(frontmatterText: string): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};
  const lines = frontmatterText.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) {
      continue;
    }
    const key = line.slice(0, colonIdx).trim();
    const rawRest = line.slice(colonIdx + 1).trim();

    if (rawRest === '>' || rawRest === '|') {
      const folded = rawRest === '>';
      const blockLines: string[] = [];
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1] ?? '';
        if (nextLine.trim().length === 0) {
          blockLines.push('');
          i += 1;
          continue;
        }
        if (!/^\s+/u.test(nextLine)) {
          break;
        }
        blockLines.push(nextLine.trim());
        i += 1;
      }
      result[key] = folded
        ? blockLines.join(' ').replace(/\s+/gu, ' ').trim()
        : blockLines.join('\n').trim();
      continue;
    }

    if (rawRest === 'true') {
      result[key] = true;
    } else if (rawRest === 'false') {
      result[key] = false;
    } else {
      result[key] = unquoteYamlScalar(rawRest);
    }
  }
  return result;
}

/**
 * Parse and strictly validate a bundled `SKILL.md` file.
 */
export function parseBundledSkillMarkdown(
  raw: string,
  filePath: string,
  directory: string,
): ParsedBundledSkill {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw);
  if (match?.[1] === undefined) {
    throw new Error(`dsh-reversume: skill file ${filePath} is missing YAML frontmatter`);
  }

  const fields = parseSimpleYamlFrontmatter(match[1]);
  const name = typeof fields.name === 'string' ? fields.name.trim() : '';
  const description = typeof fields.description === 'string' ? fields.description.trim() : '';
  const whenToUse =
    typeof fields.whenToUse === 'string' && fields.whenToUse.trim().length > 0
      ? fields.whenToUse.trim()
      : undefined;

  if (!name) {
    throw new Error(`dsh-reversume: skill file ${filePath} is missing frontmatter "name"`);
  }
  if (!isSkillName(name)) {
    throw new Error(
      `dsh-reversume: skill "${name}" in ${filePath} is not valid kebab-case (isSkillName failed)`,
    );
  }
  if (!description) {
    throw new Error(`dsh-reversume: skill file ${filePath} is missing frontmatter "description"`);
  }

  const content = raw.slice(match[0].length).trim();
  if (!content) {
    throw new Error(`dsh-reversume: skill file ${filePath} has an empty instruction body`);
  }

  const modelInvocable =
    typeof fields.modelInvocable === 'boolean' ? fields.modelInvocable : true;
  const userInvocable =
    typeof fields.userInvocable === 'boolean' ? fields.userInvocable : true;

  return {
    name,
    description,
    ...(whenToUse !== undefined ? { whenToUse } : {}),
    invocation: {
      modelInvocable,
      userInvocable,
    },
    content,
    path: filePath,
    directory,
  };
}

/**
 * Load and validate all 4 bundled Reversume skills from `<packageRoot>/skills`.
 */
export function loadBundledSkills(packageRoot: string): ParsedBundledSkill[] {
  const resolvedRoot = resolve(packageRoot);
  if (!isAbsolute(resolvedRoot)) {
    throw new Error('dsh-reversume: packageRoot must be an absolute path');
  }

  return REVERSUME_SKILL_NAMES.map((skillName) => {
    const directory = join(resolvedRoot, 'skills', skillName);
    const filePath = join(directory, 'SKILL.md');
    const raw = readFileSync(filePath, 'utf8');
    const parsed = parseBundledSkillMarkdown(raw, filePath, directory);
    if (parsed.name !== skillName) {
      throw new Error(
        `dsh-reversume: skill directory "${skillName}" frontmatter name mismatch ("${parsed.name}")`,
      );
    }
    return parsed;
  });
}

/**
 * Register all 4 bundled Reversume skills (`reversume-advisor`, `reversume-grill`,
 * `reversume-editor`, `reversume-typst-author`) on `ctx.skills`.
 */
export function registerReversumeSkills(ctx: SkillsHostContext, packageRoot: string): () => void {
  const skillsService =
    typeof ctx?.get === 'function'
      ? (ctx.get('skills') as SkillRegistryLike | undefined)
      : ctx?.skills;
  if (!skillsService) {
    return () => {};
  }

  const bundled = loadBundledSkills(packageRoot);
  const candidates: SkillCandidate[] = bundled.map((skill) => ({
    name: skill.name,
    description: skill.description,
    ...(skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {}),
    invocation: skill.invocation,
    provider: REVERSUME_SKILL_PROVIDER,
    source: 'bundled',
    rank: BUNDLED_SKILL_RANK,
    path: skill.path,
    resourceBase: {
      kind: 'directory',
      path: skill.directory.split(sep).join('/'),
    },
    locator: {
      path: skill.path,
      directory: skill.directory,
    },
  }));

  if (typeof skillsService.registerProvider === 'function') {
    const provider: SkillProvider = {
      name: REVERSUME_SKILL_PROVIDER,
      list: () => Promise.resolve(candidates),
      async get(
        candidate: SkillCandidate,
        options: SkillLookupOptions,
      ): Promise<SkillDefinition | undefined> {
        const locator = candidate.locator as { path: string; directory: string } | undefined;
        if (!locator?.path) {
          return undefined;
        }
        const raw = await readFile(locator.path, {
          encoding: 'utf8',
          ...(options?.signal !== undefined ? { signal: options.signal } : {}),
        });
        const parsed = parseBundledSkillMarkdown(raw, locator.path, locator.directory);
        return {
          name: parsed.name,
          description: parsed.description,
          ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
          invocation: parsed.invocation,
          source: candidate.source,
          provider: REVERSUME_SKILL_PROVIDER,
          path: parsed.path,
          resourceBase: {
            kind: 'directory',
            path: locator.directory.split(sep).join('/'),
          },
          content: parsed.content,
        };
      },
    };
    return skillsService.registerProvider(() => provider);
  }

  if (typeof skillsService.register === 'function') {
    const disposers = bundled.map((skill) =>
      skillsService.register!({
        name: skill.name,
        description: skill.description,
        ...(skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {}),
        invocation: skill.invocation,
        source: 'bundled',
        provider: REVERSUME_SKILL_PROVIDER,
        path: skill.path,
        resourceBase: {
          kind: 'directory',
          path: skill.directory.split(sep).join('/'),
        },
        content: skill.content,
      }),
    );
    return () => {
      for (const dispose of disposers) {
        dispose?.();
      }
    };
  }

  return () => {};
}
