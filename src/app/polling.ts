/** One request at a time; hidden tabs sleep and failures back off to at most a minute. */
export class VisiblePoller {
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private running = false;
  private failures = 0;
  private readonly visibility = () => {
    clearTimeout(this.timer);
    if (!document.hidden && !this.running) this.schedule(0);
  };
  constructor(
    private readonly work: () => Promise<unknown>,
    private readonly interval: number,
    private readonly enabled: () => boolean = () => true,
  ) {
    document.addEventListener('visibilitychange', this.visibility);
    this.schedule(interval);
  }
  private schedule(delay: number) {
    if (!this.stopped && !document.hidden)
      this.timer = setTimeout(() => {
        void this.tick();
      }, delay);
  }
  private async tick() {
    if (this.stopped || document.hidden || this.running) return;
    this.running = true;
    try {
      if (this.enabled()) await this.work();
      this.failures = 0;
    } catch {
      this.failures++;
    } finally {
      this.running = false;
      this.schedule(Math.min(60000, this.interval * 2 ** Math.min(this.failures, 4)));
    }
  }
  destroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.visibility);
  }
}
