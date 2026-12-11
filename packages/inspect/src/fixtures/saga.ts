/**
 * Mirror of `packages/examples/saga-orchestrator.test.ts`. Handlers are copied
 * verbatim (payload reads, context writes, context-dependent routing); effects
 * are stubbed, so service responses arrive as injected internal events.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import { events, states } from "@mantaq/sugar";

interface OrderRequest {
  orderId: string;
  items: string[];
  amount: number;
}

const sagaStates = states(
  "idle",
  "reservingInventory",
  "processingPayment",
  "creatingShipment",
  "notifying",
  "compensatingRefund",
  "compensatingRelease",
);
const completed = state("completed")().final();
const failed = state("failed")().final();

const START = event("START")<{ order: OrderRequest }>();
const { CANCEL } = events("CANCEL");
const INVENTORY_RESERVED = event("INVENTORY_RESERVED")<{ result: { reservationId: string } }>();
const INVENTORY_FAILED = event("INVENTORY_FAILED")<{ error: string }>();
const PAYMENT_PROCESSED = event("PAYMENT_PROCESSED")<{ result: { transactionId: string } }>();
const PAYMENT_FAILED = event("PAYMENT_FAILED")<{ error: string }>();
const SHIPMENT_CREATED = event("SHIPMENT_CREATED")<{ result: { trackingNumber: string } }>();
const SHIPMENT_FAILED = event("SHIPMENT_FAILED")<{ error: string }>();
const { NOTIFICATION_SENT, REFUND_DONE, RELEASE_DONE } = events(
  "NOTIFICATION_SENT",
  "REFUND_DONE",
  "RELEASE_DONE",
);
const NOTIFICATION_FAILED = event("NOTIFICATION_FAILED")<{ error: string }>();
const REFUND_FAILED = event("REFUND_FAILED")<{ error: string }>();
const RELEASE_FAILED = event("RELEASE_FAILED")<{ error: string }>();

type SagaContext = {
  order?: OrderRequest;
  reservationId?: string;
  transactionId?: string;
  trackingNumber?: string;
  error?: string;
  completedSteps: string[];
};

export const saga = machine("saga", {
  create: ({ clock }) => {
    const initialContext: SagaContext = { completedSteps: [] };
    return {
      actor: Actor({
        inputs: [START, CANCEL],
        outputs: [],
        internal: [
          INVENTORY_RESERVED,
          INVENTORY_FAILED,
          PAYMENT_PROCESSED,
          PAYMENT_FAILED,
          SHIPMENT_CREATED,
          SHIPMENT_FAILED,
          NOTIFICATION_SENT,
          NOTIFICATION_FAILED,
          REFUND_DONE,
          REFUND_FAILED,
          RELEASE_DONE,
          RELEASE_FAILED,
        ],
        states: [
          sagaStates.idle,
          sagaStates.reservingInventory,
          sagaStates.processingPayment,
          sagaStates.creatingShipment,
          sagaStates.notifying,
          completed,
          failed,
          sagaStates.compensatingRefund,
          sagaStates.compensatingRelease,
        ],
        initial: sagaStates.idle,
        clock,
        context: initialContext,
        setup: (m) => {
          m.state(sagaStates.reservingInventory)
            .effect({
              name: "reserveInventory",
              sends: [INVENTORY_RESERVED, INVENTORY_FAILED],
              fn: () => undefined,
            })
            .on(INVENTORY_RESERVED, {
              to: [sagaStates.processingPayment],
              handler: (event, { context }) => {
                const current = context.get();
                current.reservationId = event.payload.result.reservationId;
                current.completedSteps = [...current.completedSteps, "inventory"];
                context.set(current);
                return { state: sagaStates.processingPayment };
              },
            })
            .on(INVENTORY_FAILED, {
              to: [failed],
              handler: (event, { context }) => {
                const current = context.get();
                current.error = event.payload.error;
                context.set(current);
                return { state: failed };
              },
            });
          m.state(sagaStates.processingPayment)
            .effect({
              name: "processPayment",
              sends: [PAYMENT_PROCESSED, PAYMENT_FAILED],
              fn: () => undefined,
            })
            .on(PAYMENT_PROCESSED, {
              to: [sagaStates.creatingShipment],
              handler: (event, { context }) => {
                const current = context.get();
                current.transactionId = event.payload.result.transactionId;
                current.completedSteps = [...current.completedSteps, "payment"];
                context.set(current);
                return { state: sagaStates.creatingShipment };
              },
            })
            .on(PAYMENT_FAILED, {
              to: [sagaStates.compensatingRefund],
              handler: (event, { context }) => {
                const current = context.get();
                current.error = event.payload.error;
                current.completedSteps = [...current.completedSteps, "payment_failed"];
                context.set(current);
                return { state: sagaStates.compensatingRefund };
              },
            });
          m.state(sagaStates.creatingShipment)
            .effect({
              name: "createShipment",
              sends: [SHIPMENT_CREATED, SHIPMENT_FAILED],
              fn: () => undefined,
            })
            .on(SHIPMENT_CREATED, {
              to: [sagaStates.notifying],
              handler: (event, { context }) => {
                const current = context.get();
                current.trackingNumber = event.payload.result.trackingNumber;
                current.completedSteps = [...current.completedSteps, "shipment"];
                context.set(current);
                return { state: sagaStates.notifying };
              },
            })
            .on(SHIPMENT_FAILED, {
              to: [sagaStates.compensatingRefund],
              handler: (event, { context }) => {
                const current = context.get();
                current.error = event.payload.error;
                context.set(current);
                return { state: sagaStates.compensatingRefund };
              },
            });
          m.state(sagaStates.notifying)
            .effect({
              name: "sendNotification",
              sends: [NOTIFICATION_SENT, NOTIFICATION_FAILED],
              fn: () => undefined,
            })
            .on(NOTIFICATION_SENT, {
              to: [completed],
              handler: () => ({ state: completed }),
            })
            .on(NOTIFICATION_FAILED, {
              to: [completed],
              handler: (_event, { context }) => {
                const current = context.get();
                current.error = "Notification failed";
                context.set(current);
                return { state: completed };
              },
            });
          m.state(sagaStates.compensatingRefund)
            .effect({
              name: "runRefund",
              sends: [REFUND_DONE, REFUND_FAILED],
              fn: () => undefined,
            })
            .on(REFUND_DONE, {
              to: [failed, sagaStates.compensatingRelease],
              handler: (_event, { context }) => {
                const current = context.get();
                current.completedSteps = [...current.completedSteps, "refunded"];
                context.set(current);
                if (current.completedSteps.includes("inventory")) {
                  return { state: sagaStates.compensatingRelease };
                }
                return { state: failed };
              },
            })
            .on(REFUND_FAILED, {
              to: [failed],
              handler: (event, { context }) => {
                const current = context.get();
                current.error = `Refund failed: ${event.payload.error}`;
                context.set(current);
                return { state: failed };
              },
            });
          m.state(sagaStates.compensatingRelease)
            .effect({
              name: "releaseInventory",
              sends: [RELEASE_DONE, RELEASE_FAILED],
              fn: () => undefined,
            })
            .on(RELEASE_DONE, {
              to: [failed],
              handler: (_event, { context }) => {
                const current = context.get();
                current.completedSteps = [...current.completedSteps, "released"];
                context.set(current);
                return { state: failed };
              },
            })
            .on(RELEASE_FAILED, {
              to: [failed],
              handler: (event, { context }) => {
                const current = context.get();
                current.error = `Release failed: ${event.payload.error}`;
                context.set(current);
                return { state: failed };
              },
            });
          m.any().on(CANCEL, {
            to: [failed, sagaStates.compensatingRelease],
            handler: (_event, { context }) => {
              const current = context.get();
              if (current.completedSteps.includes("inventory")) {
                current.error = "Cancelled by user";
                context.set(current);
                return { state: sagaStates.compensatingRelease };
              }
              return { state: failed };
            },
          });
          m.state(sagaStates.idle).on(START, {
            to: [sagaStates.reservingInventory],
            handler: (received, { context }) => {
              const current = context.get();
              current.order = received.payload.order;
              context.set(current);
              return { state: sagaStates.reservingInventory };
            },
          });
        },
      }),
    };
  },
});
