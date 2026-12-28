/** A plain helper object, not a machine(...): its `create` always throws, so TypeScript infers `never`. */
export const plain = {
  id: "plain" as const,
  create: (): never => {
    throw new Error("plain is a helper object");
  },
};
