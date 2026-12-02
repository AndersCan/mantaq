/**
 * Photo queue, for the Mantaq docs: a queue that starts one upload actor per photo.
 *
 * Adding a photo starts a child in the `photos` actor map, keyed by the photo's
 * id. Each child sends its own photo: it can be confirmed, fail, and retry.
 * Clearing the queue removes every child.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";

/** The queue has no photos. */
const showingEmptyQueue = state("showingEmptyQueue")();
/** The queue has photos. */
const showingQueue = state("showingQueue")();

/** The photo is being sent. */
const sendingPhoto = state("sendingPhoto")();
/** The photo failed to send and waits for a retry. */
const waitingForRetry = state("waitingForRetry")();
/** The photo was sent. */
const photoSent = state("photoSent")().final();

/** A photo was added to the queue. */
const photoAdded = event("photoAdded")<{
  /** @example p1 */
  photoId: string;
}>();
/** The queue was cleared. */
const queueCleared = event("queueCleared")();
/** The server confirmed the upload. */
const uploadConfirmed = event("uploadConfirmed")();
/** The upload failed. */
const uploadFailed = event("uploadFailed")();
/** The retry button was pressed. */
const retryPressed = event("retryPressed")();

function createPhotoActor() {
  return Actor({
    inputs: [uploadConfirmed, uploadFailed, retryPressed],
    states: [sendingPhoto, waitingForRetry, photoSent],
    initial: sendingPhoto,
    setup: (m) => {
      m.state(sendingPhoto)
        /** The server confirmed, so the photo is sent. */
        .on(uploadConfirmed, {
          to: [photoSent],
          handler: () => ({ state: photoSent }),
        })
        /** The upload failed, so the photo waits for a retry. */
        .on(uploadFailed, {
          to: [waitingForRetry],
          handler: () => ({ state: waitingForRetry }),
        });
      m.state(waitingForRetry)
        /** Retry sends the photo again. */
        .on(retryPressed, {
          to: [sendingPhoto],
          handler: () => ({ state: sendingPhoto }),
        });
    },
  });
}

export const photoQueueMachine = machine("photoQueue", {
  create: () => {
    const photos = createActorMap((_photoId: string) => createPhotoActor());
    const actor = Actor({
      inputs: [photoAdded, queueCleared],
      states: [showingEmptyQueue, showingQueue],
      initial: showingEmptyQueue,
      setup: (m) => {
        m.state(showingEmptyQueue)
          /** The first photo starts the queue. */
          .on(photoAdded, {
            to: [showingQueue],
            handler: (added) => {
              photos.ensure(added.payload.photoId);
              return { state: showingQueue };
            },
          });
        m.state(showingQueue)
          /** Another photo joins the queue. */
          .on(photoAdded, {
            handler: (added) => {
              photos.ensure(added.payload.photoId);
              return {};
            },
          })
          /** Clearing the queue removes every photo's actor. */
          .on(queueCleared, {
            to: [showingEmptyQueue],
            handler: () => {
              for (const key of photos.keys()) photos.kill(key);
              return { state: showingEmptyQueue };
            },
          });
      },
    });
    return { actor, photos };
  },
});
