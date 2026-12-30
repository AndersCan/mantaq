/** Not a machine: a plain class named `Machine` whose `create` is typed `never`. */
export class Machine {
  readonly id = "helper" as const;
  create(): never {
    throw new Error("helper create is not a machine");
  }
}

export const helper = new Machine();
