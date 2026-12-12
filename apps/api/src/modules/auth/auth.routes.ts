import { recordErrorEvent } from '@api/core/metrics';
import {
  ApiErrorSchema,
  AuthSessionResponseSchema,
  AuthUserSchema,
  CustomerPhoneVerifyResponseSchema,
  DemoAccountsResponseSchema,
  LoginRequestSchema,
  RegisterCustomerRequestSchema,
  RegisterExecutorRequestSchema,
  SendCustomerPhoneCodeRequestSchema,
  SendCustomerPhoneCodeResponseSchema,
  VerifyCustomerPhoneCodeRequestSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  getCurrentUserFromHeader,
  listDemoAccounts,
  loginCustomer,
  loginExecutor,
  registerCustomer,
  registerExecutor,
  sendCustomerPhoneCode,
  verifyCustomerPhoneCode,
} from './auth.service';

const phoneErrors = {
  400: {
    description: 'Invalid phone, name or verification code',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
  403: {
    description: 'Phone belongs to an executor',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
};

const demoAccountsRoute = createRoute({
  method: 'get',
  path: '/demo-accounts',
  tags: ['Auth'],
  summary: 'List public demo accounts for the showcase',
  responses: {
    200: {
      description: 'Demo customer and executor credentials',
      content: {
        'application/json': {
          schema: DemoAccountsResponseSchema,
        },
      },
    },
  },
});

const registerCustomerRoute = createRoute({
  method: 'post',
  path: '/register/customer',
  tags: ['Auth'],
  summary: 'Register a customer account',
  request: {
    body: {
      content: {
        'application/json': {
          schema: RegisterCustomerRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created customer session',
      content: {
        'application/json': {
          schema: AuthSessionResponseSchema,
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
    409: {
      description: 'Email is already registered',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const registerExecutorRoute = createRoute({
  method: 'post',
  path: '/register/executor',
  tags: ['Auth'],
  summary: 'Register an executor account',
  request: {
    body: {
      content: {
        'application/json': {
          schema: RegisterExecutorRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Created executor session',
      content: {
        'application/json': {
          schema: AuthSessionResponseSchema,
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
    409: {
      description: 'Email is already registered',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const loginCustomerRoute = createRoute({
  method: 'post',
  path: '/login/customer',
  tags: ['Auth'],
  summary: 'Log in as a customer',
  request: {
    body: {
      content: {
        'application/json': {
          schema: LoginRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Customer session',
      content: {
        'application/json': {
          schema: AuthSessionResponseSchema,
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
      description: 'Invalid email or password',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Account belongs to another role',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const loginExecutorRoute = createRoute({
  method: 'post',
  path: '/login/executor',
  tags: ['Auth'],
  summary: 'Log in as an executor',
  request: {
    body: {
      content: {
        'application/json': {
          schema: LoginRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Executor session',
      content: {
        'application/json': {
          schema: AuthSessionResponseSchema,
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
      description: 'Invalid email or password',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Account belongs to another role',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const meRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['Auth'],
  summary: 'Resolve the current user from a Bearer token',
  responses: {
    200: {
      description: 'Authenticated user profile',
      content: {
        'application/json': {
          schema: AuthUserSchema,
        },
      },
    },
    401: {
      description: 'Missing or invalid access token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

export const authRoutes = new OpenAPIHono({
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
      method: 'post',
      path: '/customer/phone/send-code',
      tags: ['Auth'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: SendCustomerPhoneCodeRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Customer phone verification',
          content: { 'application/json': { schema: SendCustomerPhoneCodeResponseSchema } },
        },
        ...phoneErrors,
      },
    }),
    async (c) => c.json(await sendCustomerPhoneCode(c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/customer/phone/verify-code',
      tags: ['Auth'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: VerifyCustomerPhoneCodeRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Customer phone verification',
          content: { 'application/json': { schema: CustomerPhoneVerifyResponseSchema } },
        },
        ...phoneErrors,
      },
    }),
    async (c) => c.json(await verifyCustomerPhoneCode(c.req.valid('json')), 200),
  )
  .openapi(demoAccountsRoute, (c) => {
    return c.json(listDemoAccounts(), 200);
  })
  .openapi(registerCustomerRoute, async (c) => {
    const session = await registerCustomer(c.req.valid('json'));
    return c.json(session, 201);
  })
  .openapi(registerExecutorRoute, async (c) => {
    const session = await registerExecutor(c.req.valid('json'));
    return c.json(session, 201);
  })
  .openapi(loginCustomerRoute, async (c) => {
    const session = await loginCustomer(c.req.valid('json'));
    return c.json(session, 200);
  })
  .openapi(loginExecutorRoute, async (c) => {
    const session = await loginExecutor(c.req.valid('json'));
    return c.json(session, 200);
  })
  .openapi(meRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    return c.json(user, 200);
  });
