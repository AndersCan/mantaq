/** Settings read once from the environment at boot. */
export const config = {
  /** Sweep every corpus case, not only the lighter ones a pull request runs. Set by the nightly workflow. */
  fullSweep: process.env["VITE_FULL_TEST_SUITE"] === "1",
};
