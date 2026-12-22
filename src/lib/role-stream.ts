export const ROLE_STREAM_ERROR_PREFIX = "\u0000NOP_ROLE_ERROR:";

export function roleStreamErrorFrame(message: string) {
  return ROLE_STREAM_ERROR_PREFIX + JSON.stringify({ error: message });
}
