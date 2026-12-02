/** A helper in a `/sugar/` folder that is not sugar's `withTimeout`: the reader must not read its length. */
export interface LaterOptions {
  event: () => unknown;
}

export function armLater(_ms: number, _options: LaterOptions): void {}
