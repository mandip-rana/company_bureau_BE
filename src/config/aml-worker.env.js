/**
 * Shared rules for AML BullMQ worker startup (server.js) and post-submit delivery (aml.queue.js).
 *
 * - ENABLE_AML_WORKER explicitly false → this process does not start a worker (typical API-only host).
 * - AML_REMOTE_WORKER=true → API still enqueues jobs for a separate worker process.
 * - Otherwise (worker disabled, no remote flag) → scheduleEnsureAmlProfile runs AML inline (same as POST .../aml/sync).
 */

function isAmlWorkerExplicitlyDisabled() {
  const amlWorkerRaw = process.env.ENABLE_AML_WORKER;
  return (
    amlWorkerRaw !== undefined &&
    String(amlWorkerRaw).trim() !== '' &&
    ['false', '0', 'no', 'off'].includes(String(amlWorkerRaw).trim().toLowerCase())
  );
}

function isAmlRemoteWorkerEnabled() {
  return String(process.env.AML_REMOTE_WORKER || '').toLowerCase() === 'true';
}

/** When false, post-submit AML should not rely on the queue (no consumer in this deployment). */
function shouldEnqueueAmlJobs() {
  return !isAmlWorkerExplicitlyDisabled() || isAmlRemoteWorkerEnabled();
}

module.exports = {
  isAmlWorkerExplicitlyDisabled,
  isAmlRemoteWorkerEnabled,
  shouldEnqueueAmlJobs,
};
