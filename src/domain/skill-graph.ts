export type SkillId = number;

export interface Skill {
  readonly id: SkillId;
  readonly name: string;
  readonly parentId: SkillId | null;
}

/**
 * In-memory view of the skill taxonomy: a forest where each skill may have one parent.
 * Pure and immutable, so every other module can depend on it without I/O.
 */
export class SkillGraph {
  readonly #byId: ReadonlyMap<SkillId, Skill>;
  readonly #byName: ReadonlyMap<string, Skill>;
  readonly #children: ReadonlyMap<SkillId, readonly Skill[]>;

  private constructor(skills: readonly Skill[]) {
    this.#byId = new Map(skills.map((skill) => [skill.id, skill]));
    this.#byName = new Map(skills.map((skill) => [normalize(skill.name), skill]));

    const children = new Map<SkillId, Skill[]>();
    for (const skill of skills) {
      if (skill.parentId === null) continue;
      const siblings = children.get(skill.parentId) ?? [];
      siblings.push(skill);
      children.set(skill.parentId, siblings);
    }
    this.#children = children;
  }

  /** Builds a graph, rejecting duplicate ids, dangling parents and cycles. */
  static from(skills: readonly Skill[]): SkillGraph {
    const ids = new Set<SkillId>();
    for (const skill of skills) {
      if (ids.has(skill.id)) throw new SkillGraphError(`Duplicate skill id ${String(skill.id)}`);
      ids.add(skill.id);
    }
    for (const skill of skills) {
      if (skill.parentId !== null && !ids.has(skill.parentId)) {
        throw new SkillGraphError(
          `Skill "${skill.name}" points to unknown parent ${String(skill.parentId)}`,
        );
      }
    }
    const graph = new SkillGraph(skills);
    for (const skill of skills) graph.ancestorsOf(skill.id); // throws on cycles
    return graph;
  }

  get size(): number {
    return this.#byId.size;
  }

  all(): readonly Skill[] {
    return [...this.#byId.values()];
  }

  get(id: SkillId): Skill | undefined {
    return this.#byId.get(id);
  }

  /** Case- and whitespace-insensitive lookup, e.g. "node.js" or " Node.JS ". */
  findByName(name: string): Skill | undefined {
    return this.#byName.get(normalize(name));
  }

  search(query: string): readonly Skill[] {
    const needle = normalize(query);
    return this.all().filter((skill) => normalize(skill.name).includes(needle));
  }

  childrenOf(id: SkillId): readonly Skill[] {
    return this.#children.get(id) ?? [];
  }

  /** Ancestors from the direct parent up to the root. */
  ancestorsOf(id: SkillId): readonly Skill[] {
    const ancestors: Skill[] = [];
    const seen = new Set<SkillId>([id]);
    let parentId = this.#byId.get(id)?.parentId ?? null;
    while (parentId !== null) {
      if (seen.has(parentId)) {
        throw new SkillGraphError(`Cycle detected at skill ${String(parentId)}`);
      }
      seen.add(parentId);
      const parent = this.#byId.get(parentId);
      if (parent === undefined) break;
      ancestors.push(parent);
      parentId = parent.parentId;
    }
    return ancestors;
  }
}

export class SkillGraphError extends Error {
  override readonly name = 'SkillGraphError';
}

function normalize(name: string): string {
  return name.trim().toLowerCase();
}
