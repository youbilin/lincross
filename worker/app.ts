import { Hono } from 'hono';
import { requireSiteAuth, type AppVariables } from './middleware/auth';
import { authRoutes } from './routes/auth';
import { filesRoutes, pickupRoutes, rawRoutes } from './routes/pickup';
import { sharesRoutes } from './routes/shares';
import { uploadsRoutes } from './routes/uploads';
import type { Env } from './types';

export function createApp() {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

  // Global security headers for API responses
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('X-Frame-Options', 'DENY');
  });

  // Public auth endpoints (status, login, logout)
  app.route('/api/auth', authRoutes);

  // Health probe
  app.get('/api/health', (c) => c.json({ ok: true, service: 'lincross' }));

  // Site-wide master password cookie protection on all business routes
  app.use('/api/shares', requireSiteAuth);
  app.use('/api/shares/*', requireSiteAuth);
  app.use('/api/uploads/*', requireSiteAuth);
  app.use('/api/pickup/*', requireSiteAuth);
  app.use('/api/files/*', requireSiteAuth);
  app.use('/raw/*', requireSiteAuth);

  app.route('/api/shares', sharesRoutes);
  app.route('/api/uploads', uploadsRoutes);
  app.route('/api/pickup', pickupRoutes);
  app.route('/api/files', filesRoutes);
  app.route('/raw', rawRoutes);

  app.notFound((c) => c.json({ error: '接口不存在。' }, 404));

  app.onError((err, c) => {
    console.error('[Lincross Worker Error]', err);
    return c.json(
      {
        error: '服务内部异常，请稍后重试。',
      },
      500
    );
  });

  return app;
}

export const app = createApp();
