// A list of named things where every name is given once. The registry of a portal is made of these.

export interface Named<T> {
  /** `by` says who adds it, for the message when the name is taken. */
  add(name: string, value: T, by: string): void;
  get(name: string): T | undefined;
  /** In the order they were added. */
  values(): T[];
}

/** `noun` names one entry in messages, e.g. "panel". */
export function createNamed<T>(noun: string): Named<T> {
  const entries = new Map<string, { value: T; by: string }>();
  return {
    add(name, value, by) {
      const taken = entries.get(name);
      if (taken) throw new Error(`${by}: the ${noun} "${name}" is already registered by ${taken.by}`);
      entries.set(name, { value, by });
    },
    get: (name) => entries.get(name)?.value,
    values: () => [...entries.values()].map((e) => e.value),
  };
}
