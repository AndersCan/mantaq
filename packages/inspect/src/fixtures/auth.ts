/**
 * Mirror of `packages/examples/authentication.test.ts`. Handlers are copied
 * verbatim; effects are stubbed, so sign-in results, monitor ticks and the
 * sign-out timer arrive as injected internal events.
 */
import { Actor, event, machine } from "@mantaq/core";
import { events, states } from "@mantaq/sugar";

interface User {
  uid: string;
  email: string;
  phone?: string;
}

const authStates = states(
  "checkingAuth",
  "loggedOut",
  "signingIn",
  "loggedIn",
  "signingOut",
  "signInError",
);

const signInEvent = event("SIGN_IN")<{ phoneNumber: string }>();
const userSignedInEvent = event("USER_SIGNED_IN")<{ user: User }>();
const signInDoneEvent = event("SIGN_IN_DONE")<{ user: User }>();
const signInErrorEvent = event("SIGN_IN_ERROR")<{ error: string }>();
const authEvents = events("SIGN_OUT", "RETRY", "MONITOR_TICK", "SIGNING_OUT_DONE");

type AuthContext = {
  user?: User;
  phoneNumber?: string;
  error?: string;
};

export const auth = machine("auth", {
  create: ({ clock }) => {
    const initialContext: AuthContext = {};
    return {
      actor: Actor({
        inputs: [signInEvent, authEvents.SIGN_OUT, authEvents.RETRY],
        outputs: [],
        internal: [
          userSignedInEvent,
          signInDoneEvent,
          signInErrorEvent,
          authEvents.MONITOR_TICK,
          authEvents.SIGNING_OUT_DONE,
        ],
        states: [
          authStates.checkingAuth,
          authStates.loggedOut,
          authStates.signingIn,
          authStates.loggedIn,
          authStates.signingOut,
          authStates.signInError,
        ],
        initial: authStates.checkingAuth,
        clock,
        context: initialContext,
        setup: (m) => {
          m.state(authStates.checkingAuth)
            .effect({
              name: "monitorCheckingAuth",
              sends: [authEvents.MONITOR_TICK],
              fn: () => undefined,
            })
            .on(signInEvent, {
              to: [authStates.signingIn],
              handler: (event, { context }) => {
                const current = context.get();
                current.phoneNumber = event.payload.phoneNumber;
                context.set(current);
                return { state: authStates.signingIn };
              },
            });
          m.state(authStates.loggedIn)
            .effect({
              name: "monitorLoggedIn",
              sends: [authEvents.MONITOR_TICK],
              fn: () => undefined,
            })
            .on(authEvents.SIGN_OUT, {
              to: [authStates.signingOut],
              handler: (_event, { context }) => {
                const current = context.get();
                current.user = undefined;
                current.phoneNumber = undefined;
                context.set(current);
                return { state: authStates.signingOut };
              },
            });
          m.state(authStates.signingIn)
            .effect({
              name: "signInWithPhone",
              sends: [signInDoneEvent, signInErrorEvent],
              fn: () => undefined,
            })
            .on(signInDoneEvent, {
              to: [authStates.loggedIn],
              handler: (event, { context }) => {
                const current = context.get();
                current.user = event.payload.user;
                context.set(current);
                return { state: authStates.loggedIn };
              },
            })
            .on(signInErrorEvent, {
              to: [authStates.signInError],
              handler: (event, { context }) => {
                const current = context.get();
                current.error = event.payload.error;
                context.set(current);
                return { state: authStates.signInError };
              },
            });
          m.state(authStates.signingOut)
            .effect({
              name: "signOut",
              sends: [authEvents.SIGNING_OUT_DONE],
              fn: () => undefined,
            })
            .on(authEvents.SIGNING_OUT_DONE, {
              to: [authStates.loggedOut],
              handler: () => ({
                state: authStates.loggedOut,
              }),
            });
          m.any().on(authEvents.MONITOR_TICK, { handler: () => ({}) });
          m.state(authStates.loggedOut).on(signInEvent, {
            to: [authStates.signingIn],
            handler: (received, { context }) => {
              const current = context.get();
              current.phoneNumber = received.payload.phoneNumber;
              context.set(current);
              return { state: authStates.signingIn };
            },
          });
          m.state(authStates.signInError)
            .on(authEvents.RETRY, {
              to: [authStates.signingIn],
              handler: () => ({ state: authStates.signingIn }),
            })
            .on(signInEvent, {
              to: [authStates.signingIn],
              handler: (event, { context }) => {
                const current = context.get();
                current.phoneNumber = event.payload.phoneNumber;
                context.set(current);
                return { state: authStates.signingIn };
              },
            });
        },
      }),
    };
  },
});
