export const RECORDING_COMMANDS = Object.freeze(['start', 'stop', 'split']);
export const HISTORY_STATUSES = Object.freeze(['recording', 'completed', 'interrupted', 'failed']);

export function isValidRecordingCommand(value) {
  return typeof value === 'string' && RECORDING_COMMANDS.includes(value);
}

// Legacy filesystem inference uses complete/incomplete. Only this boundary maps
// them into the single UI/API vocabulary; raw values never leave the scanner.
export function normalizeHistoryStatus(raw) {
  switch (raw) {
    case 'complete':
    case 'completed':
      return 'completed';
    case 'incomplete':
    case 'interrupted':
      return 'interrupted';
    case 'failed':
      return 'failed';
    case 'recording':
      return 'recording';
    default:
      return 'failed';
  }
}

export function isCanonicalHistoryStatus(value) {
  return HISTORY_STATUSES.includes(value);
}