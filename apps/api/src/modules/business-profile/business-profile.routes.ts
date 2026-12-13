import { AppError } from '@api/core/errors';
import { recordDomainEvent, recordErrorEvent } from '@api/core/metrics';
import {
  ApiErrorSchema,
  BusinessDocumentKindSchema,
  BusinessDocumentSchema,
  BusinessRequestSchema,
  BusinessWorkspaceResponseSchema,
  CompleteCustomerOnboardingRequestSchema,
  CrawlEnrichRequestSchema,
  CrawlMirrorRequestSchema,
  CrawlMirrorResponseSchema,
  type CrawlStreamEvent,
  CreateBusinessRequestInputSchema,
  DeleteBusinessDocumentResponseSchema,
  EnrichBusinessProfileRequestSchema,
  UpdateCustomerCompanySchema,
  UpsertAdaptiveContextRequestSchema,
  VerifyBusinessProfileFieldsRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { streamSSE } from 'hono/streaming';
import {
  completeCustomerOnboarding,
  createMyBusinessRequest,
  deleteMyBusinessDocument,
  downloadMyBusinessDocument,
  enrichMyBusinessProfile,
  getMyBusinessWorkspace,
  listMyBusinessRequests,
  mirrorMyCrawlUrl,
  prepareBusinessProfileEnrichment,
  updateMyCustomerCompany,
  uploadMyBusinessDocument,
  upsertMyAdaptiveContext,
  verifyMyBusinessProfileFields,
} from './business-profile.service';

const getMeRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['BusinessProfile'],
  summary: 'Get authenticated customer business workspace',
  responses: {
    200: {
      description: 'Customer business profile, member, systems, requests, and interaction history',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may access business profiles',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const completeOnboardingRoute = createRoute({
  method: 'post',
  path: '/onboarding/complete',
  tags: ['BusinessProfile'],
  summary: 'Complete customer onboarding with protected $0 Agentic Deep-Search',
  request: {
    body: {
      content: {
        'application/json': {
          schema: CompleteCustomerOnboardingRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Created or updated customer business workspace',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation error or unsafe website URL',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may complete business onboarding',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    429: {
      description: 'Per-user Deep-Search hourly quota exceeded',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const enrichProfileRoute = createRoute({
  method: 'post',
  path: '/me/enrich',
  tags: ['BusinessProfile'],
  summary: 'Re-run $0 Agentic Deep-Search on unconfirmed business profile fields',
  request: {
    body: {
      content: {
        'application/json': {
          schema: EnrichBusinessProfileRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated business workspace with refreshed unconfirmed hypotheses',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation error or unsafe website URL',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may enrich business profiles',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    429: {
      description: 'Per-user Deep-Search hourly quota exceeded',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const enrichStreamRoute = createRoute({
  method: 'post',
  path: '/me/enrich/stream',
  tags: ['BusinessProfile'],
  summary: 'Stream website snapshots and evidence during business profile enrichment',
  request: {
    body: { content: { 'application/json': { schema: CrawlEnrichRequestSchema } }, required: true },
  },
  responses: {
    ...enrichProfileRoute.responses,
    200: {
      description: 'Server-sent crawl events, serialized as JSON in SSE data fields',
      content: { 'text/event-stream': { schema: z.string() } },
    },
  },
});

const crawlMirrorRoute = createRoute({
  method: 'post',
  path: '/me/crawl-mirror',
  tags: ['BusinessProfile'],
  summary: 'Fetch and sanitize any real website page into a DOM mirror for the crawler stage',
  request: {
    body: {
      content: { 'application/json': { schema: CrawlMirrorRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Sanitized HTML+CSS page mirror plus extracted grounded evidence',
      content: { 'application/json': { schema: CrawlMirrorResponseSchema } },
    },
    400: {
      description: 'Validation error or unsafe website URL',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    403: {
      description: 'Only customer accounts may mirror website pages',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    429: {
      description: 'Per-user crawl mirror hourly rate limit exceeded',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
    502: {
      description: 'Upstream page could not be fetched or returned no usable document',
      content: { 'application/json': { schema: ApiErrorSchema } },
    },
  },
});

const verifyFieldsRoute = createRoute({
  method: 'patch',
  path: '/me/verify',
  tags: ['BusinessProfile'],
  summary: 'Confirm or correct extracted business profile fields with audit trail',
  request: {
    body: {
      content: {
        'application/json': {
          schema: VerifyBusinessProfileFieldsRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated business workspace with verified fields and interaction history',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid verification payload',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may verify business profiles',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const upsertAdaptiveContextRoute = createRoute({
  method: 'patch',
  path: '/me/adaptive-context',
  tags: ['BusinessProfile'],
  summary: 'Update adaptive business context (scale, representative position, IT systems)',
  request: {
    body: {
      content: {
        'application/json': {
          schema: UpsertAdaptiveContextRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated business workspace with adaptive context',
      content: {
        'application/json': {
          schema: BusinessWorkspaceResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid adaptive context payload',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may update adaptive context',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const listRequestsRoute = createRoute({
  method: 'get',
  path: '/requests',
  tags: ['BusinessProfile'],
  summary: 'List business requests for the authenticated customer profile',
  responses: {
    200: {
      description: 'Customer business requests ordered newest first',
      content: {
        'application/json': {
          schema: z.object({
            requests: z.array(BusinessRequestSchema),
          }),
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may view business requests',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const createRequestRoute = createRoute({
  method: 'post',
  path: '/requests',
  tags: ['BusinessProfile'],
  summary: 'Create a new business request under the authenticated customer profile',
  request: {
    body: {
      content: {
        'application/json': {
          schema: CreateBusinessRequestInputSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created business request',
      content: {
        'application/json': {
          schema: BusinessRequestSchema,
        },
      },
    },
    400: {
      description: 'Invalid request payload',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may create business requests',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile does not exist yet',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const uploadDocumentRoute = createRoute({
  method: 'post',
  path: '/documents',
  tags: ['BusinessProfile'],
  summary: 'Upload a business document (ТЗ, process doc, PDF/DOC/DOCX/MD/TXT/CSV/JSON) to S3',
  request: {
    body: {
      content: {
        'multipart/form-data': {
          schema: z.object({
            file: z.any().openapi({
              type: 'string',
              format: 'binary',
              description: 'Document file (.txt, .md, .csv, .json, .pdf, .doc, .docx up to 10 MB)',
            }),
            kind: BusinessDocumentKindSchema.optional(),
            businessRequestId: z.string().uuid().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Uploaded document metadata and extracted text preview',
      content: {
        'application/json': {
          schema: BusinessDocumentSchema,
        },
      },
    },
    400: {
      description: 'Unsupported document type, oversized file, or validation error',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may upload business documents',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Business profile or referenced request does not exist',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const documentIdParamSchema = z.object({
  documentId: z.string().uuid(),
});

const downloadDocumentRoute = createRoute({
  method: 'get',
  path: '/documents/{documentId}/download',
  tags: ['BusinessProfile'],
  summary: 'Download an uploaded business document binary stream',
  request: {
    params: documentIdParamSchema,
  },
  responses: {
    200: {
      description: 'Raw document binary payload with Content-Disposition attachment header',
      content: {
        'application/octet-stream': {
          schema: z.string().openapi({ format: 'binary' }),
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may download business documents',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Document not found or inaccessible',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const deleteDocumentRoute = createRoute({
  method: 'delete',
  path: '/documents/{documentId}',
  tags: ['BusinessProfile'],
  summary: 'Delete an uploaded business document from S3 and database',
  request: {
    params: documentIdParamSchema,
  },
  responses: {
    200: {
      description: 'Deleted document identifier',
      content: {
        'application/json': {
          schema: DeleteBusinessDocumentResponseSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid Bearer token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Only customer accounts may delete business documents',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    404: {
      description: 'Document not found or inaccessible',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

function buildAttachmentContentDisposition(filename: string): string {
  const cleanName = filename.replace(/[\r\n"]/g, '_');
  const asciiFallback =
    cleanName
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/_{2,}/g, '_')
      .replace(/^_+|_+$/g, '') || 'document';
  const utf8Encoded = encodeURIComponent(cleanName).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

function isUploadedFile(value: unknown): value is File {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as File).arrayBuffer === 'function' &&
    typeof (value as File).name === 'string' &&
    typeof (value as File).size === 'number'
  );
}

export const businessProfileRoutes = new OpenAPIHono({
  defaultHook: (result, c) => {
    if (result.success) {
      return;
    }

    const details = result.error.issues.map((issue) => {
      const path = issue.path.join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    });

    const message = details.join('; ') || 'Некорректные данные запроса';
    const requestId = (c.get('requestId') as string | undefined) ?? null;

    recordErrorEvent({
      requestId,
      method: c.req.method,
      route: c.req.path,
      status: 400,
      code: 'VALIDATION_ERROR',
      message,
      details,
      stack: null,
    });

    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message,
          ...(requestId ? { requestId } : {}),
        },
      },
      400,
    );
  },
})
  .openapi(
    createRoute({
      method: 'patch',
      path: '/me',
      tags: ['BusinessProfile'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: UpdateCustomerCompanySchema } },
        },
      },
      responses: getMeRoute.responses,
    }),
    async (c) =>
      c.json(
        await updateMyCustomerCompany(c.req.header('authorization'), c.req.valid('json')),
        200,
      ),
  )
  .openapi(getMeRoute, async (c) => {
    const workspace = await getMyBusinessWorkspace(c.req.header('authorization'));
    return c.json(workspace, 200);
  })
  .openapi(completeOnboardingRoute, async (c) => {
    const workspace = await completeCustomerOnboarding(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(enrichProfileRoute, async (c) => {
    const workspace = await enrichMyBusinessProfile(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(enrichStreamRoute, async (c) => {
    const enrich = await prepareBusinessProfileEnrichment(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    c.header('X-Accel-Buffering', 'no');
    c.header('X-Content-Type-Options', 'nosniff');

    return streamSSE(c, async (stream) => {
      // Cancel reads and stop before persistence if the client disconnects during the crawl.
      const controller = new AbortController();
      stream.onAbort(() => controller.abort());
      const disconnect = AbortSignal.any([controller.signal, c.req.raw.signal]);
      const signal = AbortSignal.any([disconnect, AbortSignal.timeout(45_000)]);
      let pending = Promise.resolve();
      const publish = (event: CrawlStreamEvent) => {
        if (disconnect.aborted) return;
        if (event.type === 'fallback') {
          recordDomainEvent('business_profile', 'enrich_stream_fallback', event.reason);
        }
        pending = pending.then(async () => {
          if (!disconnect.aborted) {
            await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
          }
        });
      };
      // Keep Bun's streaming idle timeout from closing the response during synthesis.
      let heartbeatPending = false;
      const heartbeat = setInterval(() => {
        if (disconnect.aborted || heartbeatPending) return;
        heartbeatPending = true;
        pending = pending.then(async () => {
          if (!disconnect.aborted) await stream.write(': keep-alive\n\n');
          heartbeatPending = false;
        });
      }, 5000);
      recordDomainEvent('business_profile', 'enrich_stream', 'started');
      try {
        await enrich({ onProgress: publish, signal });
        if (disconnect.aborted) return;
        publish({ type: 'done' });
        recordDomainEvent('business_profile', 'enrich_stream', 'ok');
      } catch (error) {
        if (disconnect.aborted) return;
        const deadline = signal.aborted;
        const code = deadline
          ? 'CRAWL_TIMEOUT'
          : error instanceof AppError
            ? error.code
            : 'CRAWL_FAILED';
        const message =
          error instanceof AppError
            ? error.message
            : 'Не удалось завершить автосбор данных о компании';
        recordDomainEvent('business_profile', 'enrich_stream', deadline ? 'timeout' : 'error');
        recordErrorEvent({
          requestId: (c.get('requestId') as string | undefined) ?? null,
          method: c.req.method,
          route: c.req.path,
          status: deadline ? 504 : error instanceof AppError ? error.statusCode : 500,
          code,
          message,
          stack: null,
        });
        publish({ type: 'error', error: { code, message } });
      } finally {
        clearInterval(heartbeat);
        if (disconnect.aborted) recordDomainEvent('business_profile', 'enrich_stream', 'aborted');
        await pending;
      }
    });
  })
  .openapi(crawlMirrorRoute, async (c) => {
    const mirror = await mirrorMyCrawlUrl(c.req.header('authorization'), c.req.valid('json'));
    return c.json(mirror, 200);
  })
  .openapi(verifyFieldsRoute, async (c) => {
    const workspace = await verifyMyBusinessProfileFields(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(upsertAdaptiveContextRoute, async (c) => {
    const workspace = await upsertMyAdaptiveContext(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(workspace, 200);
  })
  .openapi(listRequestsRoute, async (c) => {
    const result = await listMyBusinessRequests(c.req.header('authorization'));
    return c.json(result, 200);
  })
  .openapi(createRequestRoute, async (c) => {
    const created = await createMyBusinessRequest(
      c.req.header('authorization'),
      c.req.valid('json'),
    );
    return c.json(created, 201);
  })
  .openapi(uploadDocumentRoute, async (c) => {
    const form = c.req.valid('form');
    const rawFile = form.file;
    if (!isUploadedFile(rawFile)) {
      throw new AppError('VALIDATION_ERROR', 'Поле file обязательно для загрузки документа', 400);
    }

    const created = await uploadMyBusinessDocument(c.req.header('authorization'), {
      file: rawFile,
      kind: typeof form.kind === 'string' ? form.kind : undefined,
      businessRequestId:
        typeof form.businessRequestId === 'string' ? form.businessRequestId : undefined,
    });
    return c.json(created, 201);
  })
  .openapi(downloadDocumentRoute, async (c) => {
    const { documentId } = c.req.valid('param');
    const result = await downloadMyBusinessDocument(c.req.header('authorization'), documentId);
    const bodyCopy = new Uint8Array(result.body);

    return new Response(bodyCopy, {
      status: 200,
      headers: {
        'content-type': result.contentType,
        'content-disposition': buildAttachmentContentDisposition(result.document.originalName),
        'content-length': String(bodyCopy.byteLength),
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    });
  })
  .openapi(deleteDocumentRoute, async (c) => {
    const { documentId } = c.req.valid('param');
    const result = await deleteMyBusinessDocument(c.req.header('authorization'), documentId);
    return c.json(result, 200);
  });
