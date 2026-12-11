import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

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
  const requestId = c.get('requestId') as string | undefined;

  if (err instanceof AppError) {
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

  console.error('[api:error]', err);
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
  const requestId = c.get('requestId') as string | undefined;
  return c.json(
    {
      error: {
        code: 'NOT_FOUND',
        message: `Route ${c.req.method} ${c.req.path} not found`,
        ...(requestId ? { requestId } : {}),
      },
    },
    404,
  );
}
