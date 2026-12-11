import { app } from './app';
import { config } from './core/config';
import { closeDatabase } from './core/db';
import { closeRedis } from './core/redis';

const server = Bun.serve({
  port: config.PORT,
  fetch: app.fetch,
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
