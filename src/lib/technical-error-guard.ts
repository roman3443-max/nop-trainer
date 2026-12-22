/**
 * Stops an external-call series after three consecutive identical technical
 * failures. A successful call or a different error resets the streak.
 */
export class ConsecutiveTechnicalErrorGuard {
  private lastCode: string | null = null;
  private count = 0;

  push(code: string | null | undefined): { code: string; count: number } | null {
    if (!code) {
      this.reset();
      return null;
    }
    if (code === this.lastCode) this.count += 1;
    else {
      this.lastCode = code;
      this.count = 1;
    }
    return this.count >= 3 ? { code, count: this.count } : null;
  }

  reset() {
    this.lastCode = null;
    this.count = 0;
  }

  snapshot() {
    return { lastCode: this.lastCode, count: this.count };
  }
}
