export const GENERATION_PROVIDER_REQUEST_TIMEOUT_MS = 20 * 60 * 1000;
export const GENERATION_PROVIDER_POLL_TIMEOUT_MS = 30 * 1000;

// Keep stale-task recovery above the longest in-flight provider request.
export const GENERATION_PROCESSING_STALE_TIMEOUT_MS = 25 * 60 * 1000;
