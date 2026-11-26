import { app } from './app';
import { runScheduledCleanup } from './services/cleanup';
import type { Env } from './types';

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    const task = runScheduledCleanup(env, 50).then((res) => {
      console.log('[Lincross Cron Cleanup]', JSON.stringify(res));
    });
    ctx.waitUntil(task);
  },
};
