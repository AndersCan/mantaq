/**
 * Photo upload, for the Mantaq docs: one screen with two parts that run side by side.
 *
 * The screen shows the upload form until a photo is uploaded. Two regions run
 * alongside it: `upload` (waiting for a photo, sending it, sent) and `network`
 * (online, offline). Send each region its own events; the screen reacts when
 * `upload` reports `photoUploaded`.
 */
import { Actor, event, machine, state } from "@mantaq/core";

/** The upload screen is showing. */
const showingUploadScreen = state("showingUploadScreen")();
/** The uploaded photo is showing. */
const showingUploadedPhoto = state("showingUploadedPhoto")().final();

/** The upload region waits for a photo. */
const waitingForPhoto = state("waitingForPhoto")();
/** The upload region is sending the photo. */
const sendingPhoto = state("sendingPhoto")();
/** The photo was sent. */
const photoSent = state("photoSent")().final();

/** The network region is online. */
const online = state("online")();
/** The network region is offline. */
const offline = state("offline")();

/** A photo was picked. */
const photoPicked = event("photoPicked")<{ fileName: string }>();
/** The server confirmed the upload. */
const uploadConfirmed = event("uploadConfirmed")();
/** The connection was lost. */
const connectionLost = event("connectionLost")();
/** The connection came back. */
const connectionRestored = event("connectionRestored")();
/** The photo was uploaded (the upload region tells the screen). */
const photoUploaded = event("photoUploaded")();

export const photoUploadMachine = machine("photoUpload", {
  create: () => {
    const upload = Actor({
      inputs: [photoPicked, uploadConfirmed],
      outputs: [photoUploaded],
      states: [waitingForPhoto, sendingPhoto, photoSent],
      initial: waitingForPhoto,
      setup: (m) => {
        m.state(waitingForPhoto)
          /** A photo was picked, so the visitor confirms the upload. */
          .on(photoPicked, {
            to: [sendingPhoto],
            handler: () => ({ state: sendingPhoto }),
          });
        m.state(sendingPhoto)
          /** The upload was confirmed, so the photo is sent. */
          .on(uploadConfirmed, {
            to: [photoSent],
            handler: () => ({ state: photoSent, emit: [photoUploaded.create()] }),
          });
      },
    });
    const network = Actor({
      inputs: [connectionLost, connectionRestored],
      states: [online, offline],
      initial: online,
      setup: (m) => {
        m.state(online)
          /** The connection was lost. */
          .on(connectionLost, {
            to: [offline],
            handler: () => ({ state: offline }),
          });
        m.state(offline)
          /** The connection is back. */
          .on(connectionRestored, {
            to: [online],
            handler: () => ({ state: online }),
          });
      },
    });
    const actor = Actor({
      inputs: [],
      internal: [photoUploaded],
      states: [showingUploadScreen, showingUploadedPhoto],
      initial: showingUploadScreen,
      regions: { upload, network },
      setup: (m) => {
        m.state(showingUploadScreen)
          /** The photo was uploaded, so the upload screen shows. */
          .on(photoUploaded, {
            to: [showingUploadedPhoto],
            handler: () => ({ state: showingUploadedPhoto }),
          });
      },
    });
    return { actor };
  },
});
