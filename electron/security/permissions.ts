const SESSION_DURATION_MS = 60_000;
let armedUntil = 0;

export function armSession(): number {
  armedUntil = Date.now() + SESSION_DURATION_MS;
  return armedUntil;
}
export function disarmSession(): void { armedUntil = 0; }
export function isSessionArmed(): boolean {
  if (Date.now() >= armedUntil) { armedUntil = 0; return false; }
  return true;
}
export function permissionExpiry(): number | null {
  return isSessionArmed() ? armedUntil : null;
}
export function assertSessionArmed(): void {
  if (!isSessionArmed()) throw new Error("Computer control is paused. Enable a new session to continue.");
}
