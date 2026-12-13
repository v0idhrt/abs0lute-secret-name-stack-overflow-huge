import { app } from './app';
import { config } from './core/config';
import { closeDatabase } from './core/db';
import { closeRedis } from './core/redis';

const server = Bun.serve({
  port: config.PORT,
  fetch(request, server) {
    // These handlers may wait for multiple model calls before sending the first byte.
    const path = new URL(request.url).pathname;
    if (
      /^\/api\/v1\/(?:diagnostic\/sessions|matching\/projects|business-profile\/me)(?:\/|$)/.test(
        path,
      )
    ) {
      server.timeout(request, 120);
    }
    return app.fetch(request, server);
  },
});

console.info(`[api] Listening on http://localhost:${server.port} (docs: /api/docs)`);

async function shutdown(signal: string) {
  console.info(`[api] Received ${signal}, shutting down gracefully...`);
  await server.stop();
  await Promise.all([closeDatabase(), closeRedis()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
