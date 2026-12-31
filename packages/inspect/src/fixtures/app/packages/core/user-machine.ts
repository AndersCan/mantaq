// An app's own Machine interface, under a folder named packages/core: not core's.
export interface Machine {
  readonly id: "app-helper";
  create(): never;
}

export const helper: Machine = {
  id: "app-helper",
  create: () => {
    throw new Error("app helper create is not a machine");
  },
};
