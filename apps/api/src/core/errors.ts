import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { recordErrorEvent, redactSensitiveText } from './metrics';

const MAX_STACK_LINES = 6;

function truncateStack(stack: string | undefined): string | null {
  if (!stack) {
    return null;
  }
  const lines = stack
    .split('\n')
    .slice(0, MAX_STACK_LINES)
    .map((line) => line.trimEnd());
  return lines.length > 0 ? lines.join('\n') : null;
}

export class AppError extends Error {
  readonly code: string;
  readonly statusCode: ContentfulStatusCode;

  constructor(code: string, message: string, statusCode: ContentfulStatusCode = 400) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function handleError(err: Error, c: Context) {
  const requestId = (c.get('requestId') as string | undefined) ?? null;

  if (err instanceof AppError) {
    recordErrorEvent({
      requestId,
      method: c.req.method,
      route: c.req.path,
      status: err.statusCode,
      code: err.code,
      message: err.message,
      stack: err.statusCode >= 500 ? truncateStack(err.stack) : null,
    });

    return c.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(requestId ? { requestId } : {}),
        },
      },
      err.statusCode,
    );
  }

  recordErrorEvent({
    requestId,
    method: c.req.method,
    route: c.req.path,
    status: 500,
    code: 'INTERNAL_SERVER_ERROR',
    message: err.message || 'Unexpected server error',
    stack: truncateStack(err.stack),
  });

  console.error('[api:error]', redactSensitiveText(err.stack ?? err.message));
  return c.json(
    {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unexpected server error',
        ...(requestId ? { requestId } : {}),
      },
    },
    500,
  );
}

export function handleNotFound(c: Context) {
  const requestId = (c.get('requestId') as string | undefined) ?? null;
  const message = `Route ${c.req.method} ${c.req.path} not found`;

  recordErrorEvent({
    requestId,
    method: c.req.method,
    route: c.req.path,
    status: 404,
    code: 'NOT_FOUND',
    message,
    stack: null,
  });

  return c.json(
    {
      error: {
        code: 'NOT_FOUND',
        message,
        ...(requestId ? { requestId } : {}),
      },
    },
    404,
  );
}
