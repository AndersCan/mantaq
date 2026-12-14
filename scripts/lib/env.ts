/** The process environment for the test setup modules: they change it in place, so it is shared, not copied. */
export const processEnv: NodeJS.ProcessEnv = process.env;
