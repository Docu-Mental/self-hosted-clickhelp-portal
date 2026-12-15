import { DurableObject } from "cloudflare:workers";

// One instance of this object holds a single counter for the whole site.
export class DailyCap extends DurableObject {
  // Returns true and counts the request if today's limit isn't reached yet.
  async hit(limit: number): Promise<boolean> {
    const today = new Date().toISOString().slice(0, 10); // UTC date, e.g. 2026-12-15
    const saved = await this.ctx.storage.get<{ day: string; count: number }>("counter");
    const state = saved && saved.day === today ? saved : { day: today, count: 0 };
    if (state.count >= limit) return false;
    state.count += 1;
    await this.ctx.storage.put("counter", state);
    return true;
  }
}