/**
 * Installation videos (SEND VIDEO in the configurator, the video panel of the customer page).
 *
 *   status 'on-hold' — the six videos are being revised (AEROEX, 18 Dec 2026) and are NOT published: SEND VIDEO is
 *                      disabled and says why, customer links carry no video, the customer page shows no video section
 *                      and never asks the server for one.
 *   status 'ready'   — the revised videos are approved and uploaded to the private bucket "install-videos"
 *                      (docs/BACKEND.md): SEND VIDEO and the customer page's video panel work as built.
 */
export const INSTALL_VIDEOS = Object.freeze({
  status: 'on-hold',
  reason: 'The installation videos are being revised and are not available yet.',
});

export const videosReady = () => INSTALL_VIDEOS.status === 'ready';
