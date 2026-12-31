// An app helper under a package.json that is not valid JSON: inspect reads it as no package, not as core's.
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
