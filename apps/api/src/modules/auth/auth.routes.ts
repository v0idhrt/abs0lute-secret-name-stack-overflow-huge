import { recordErrorEvent } from '@api/core/metrics';
import {
  ActivateCustomerRoleRequestSchema,
  ActivateExecutorRoleRequestSchema,
  ApiErrorSchema,
  AuthSessionResponseSchema,
  AuthUserSchema,
  CompletePhoneRegistrationSchema,
  CustomerPhoneVerifyResponseSchema,
  DemoAccountsResponseSchema,
  ExecutorPhoneVerifyResponseSchema,
  LoginRequestSchema,
  LogoutAuthSessionRequestSchema,
  LogoutAuthSessionResponseSchema,
  PhoneOtpChallengeSchema,
  PhoneOtpSessionSchema,
  PhoneOtpVerificationSchema,
  RefreshAuthSessionRequestSchema,
  RegisterCustomerRequestSchema,
  RegisterExecutorRequestSchema,
  RequestPhoneOtpSchema,
  SendCustomerPhoneCodeRequestSchema,
  SendCustomerPhoneCodeResponseSchema,
  SendExecutorPhoneCodeRequestSchema,
  SendExecutorPhoneCodeResponseSchema,
  SwitchAccountRoleRequestSchema,
  UpdateCustomerAccountRequestSchema,
  VerifyCustomerPhoneCodeRequestSchema,
  VerifyExecutorPhoneCodeRequestSchema,
  VerifyPhoneOtpSchema,
} from '@app/shared';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  activateCustomerRole,
  activateExecutorRole,
  completePhoneRegistration,
  getCurrentUserFromHeader,
  listDemoAccounts,
  loginCurator,
  loginCustomer,
  loginExecutor,
  loginExpert,
  loginManager,
  logoutSession,
  refreshSession,
  registerCustomer,
  registerExecutor,
  requestPhoneOtp,
  sendCustomerPhoneCode,
  sendExecutorPhoneCode,
  switchAccountRole,
  updateMyCustomerAccount,
  verifyCustomerPhoneCode,
  verifyExecutorPhoneCode,
  verifyPhoneOtp,
} from './auth.service';

const phoneErrors = {
  400: {
    description: 'Invalid phone, name or verification code',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
  403: {
    description: 'Phone belongs to another role',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
  401: {
    description: 'Missing or invalid Bearer token',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
  409: {
    description: 'Phone number or email already registered',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
  429: {
    description: 'OTP retry cooldown',
    content: { 'application/json': { schema: ApiErrorSchema } },
  },
  503: {
    description: 'SMS delivery is unavailable in this environment',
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
      description: 'Demo credentials',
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
      description: 'Authenticated session',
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

const refreshSessionRoute = createRoute({
  method: 'post',
  path: '/refresh',
  tags: ['Auth'],
  summary: 'Rotate an opaque refresh token and issue a fresh access JWT',
  request: {
    body: {
      content: {
        'application/json': {
          schema: RefreshAuthSessionRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Rotated session with a new access and refresh token',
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
      description: 'Refresh token is unknown, expired, revoked or already rotated',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const logoutSessionRoute = createRoute({
  method: 'post',
  path: '/logout',
  tags: ['Auth'],
  summary: 'Revoke an opaque refresh token (idempotent)',
  request: {
    body: {
      content: {
        'application/json': {
          schema: LogoutAuthSessionRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Logout acknowledged',
      content: {
        'application/json': {
          schema: LogoutAuthSessionResponseSchema,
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
  },
});

const switchRoleRoute = createRoute({
  method: 'post',
  path: '/switch-role',
  tags: ['Auth'],
  summary: 'Switch active role between customer and executor for a dual-role account (FLOW 08)',
  request: {
    body: {
      content: {
        'application/json': {
          schema: SwitchAccountRoleRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated session with switched active role',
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
      description: 'Missing or invalid access token',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    403: {
      description: 'Role switching is not available for staff accounts',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
    409: {
      description: 'Target role profile onboarding is required first',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const activateCustomerRoleRoute = createRoute({
  method: 'post',
  path: '/activate-role/customer',
  tags: ['Auth'],
  summary: 'Activate the customer role and provision BusinessProfile + Organization (FLOW 08)',
  request: {
    body: {
      content: {
        'application/json': {
          schema: ActivateCustomerRoleRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Activated customer role session',
      content: {
        'application/json': {
          schema: AuthSessionResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid request payload or INN/website',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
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
    403: {
      description: 'Role activation is not available for staff accounts',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
        },
      },
    },
  },
});

const activateExecutorRoleRoute = createRoute({
  method: 'post',
  path: '/activate-role/executor',
  tags: ['Auth'],
  summary:
    'Activate the executor role and provision unverified FLOW 01 ContractorProfile + Organization (FLOW 08)',
  request: {
    body: {
      content: {
        'application/json': {
          schema: ActivateExecutorRoleRequestSchema,
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Activated executor role session',
      content: {
        'application/json': {
          schema: AuthSessionResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid request payload or INN',
      content: {
        'application/json': {
          schema: ApiErrorSchema,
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
    403: {
      description: 'Role activation is not available for staff accounts',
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
      path: '/otp/request',
      tags: ['Auth'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: RequestPhoneOtpSchema } },
        },
      },
      responses: {
        ...phoneErrors,
        200: {
          description: 'Customer account',
          content: { 'application/json': { schema: PhoneOtpChallengeSchema } },
        },
      },
    }),
    async (c) => c.json(await requestPhoneOtp(c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/otp/verify',
      tags: ['Auth'],
      request: {
        body: { required: true, content: { 'application/json': { schema: VerifyPhoneOtpSchema } } },
      },
      responses: {
        ...phoneErrors,
        200: {
          description: 'Customer account',
          content: { 'application/json': { schema: PhoneOtpVerificationSchema } },
        },
      },
    }),
    async (c) => c.json(await verifyPhoneOtp(c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/otp/complete-registration',
      tags: ['Auth'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: CompletePhoneRegistrationSchema } },
        },
      },
      responses: {
        ...phoneErrors,
        200: {
          description: 'Customer account',
          content: { 'application/json': { schema: PhoneOtpSessionSchema } },
        },
      },
    }),
    async (c) => c.json(await completePhoneRegistration(c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'patch',
      path: '/me',
      tags: ['Auth'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: UpdateCustomerAccountRequestSchema } },
        },
      },
      responses: {
        ...phoneErrors,
        200: {
          description: 'Customer account',
          content: {
            'application/json': {
              schema: meRoute.responses[200].content['application/json'].schema,
            },
          },
        },
      },
    }),
    async (c) =>
      c.json(
        await updateMyCustomerAccount(c.req.header('authorization'), c.req.valid('json')),
        200,
      ),
  )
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
  .openapi(
    createRoute({
      method: 'post',
      path: '/executor/phone/send-code',
      tags: ['Auth'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: SendExecutorPhoneCodeRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Executor phone verification',
          content: { 'application/json': { schema: SendExecutorPhoneCodeResponseSchema } },
        },
        ...phoneErrors,
      },
    }),
    async (c) => c.json(await sendExecutorPhoneCode(c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/executor/phone/verify-code',
      tags: ['Auth'],
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: VerifyExecutorPhoneCodeRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'Executor phone verification',
          content: { 'application/json': { schema: ExecutorPhoneVerifyResponseSchema } },
        },
        ...phoneErrors,
        409: {
          description: 'Email already exists',
          content: { 'application/json': { schema: ApiErrorSchema } },
        },
      },
    }),
    async (c) => c.json(await verifyExecutorPhoneCode(c.req.valid('json')), 200),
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
  .openapi(
    createRoute({
      ...loginExecutorRoute,
      path: '/login/manager',
      summary: 'Log in as a verification manager',
    }),
    async (c) => c.json(await loginManager(c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      ...loginExecutorRoute,
      path: '/login/curator',
      summary: 'Log in as a safe deal curator',
    }),
    async (c) => c.json(await loginCurator(c.req.valid('json')), 200),
  )
  .openapi(
    createRoute({
      ...loginExecutorRoute,
      path: '/login/expert',
      summary: 'Log in as an Association domain expert',
    }),
    async (c) => c.json(await loginExpert(c.req.valid('json')), 200),
  )
  .openapi(meRoute, async (c) => {
    const user = await getCurrentUserFromHeader(c.req.header('authorization'));
    return c.json(user, 200);
  })
  .openapi(refreshSessionRoute, async (c) => {
    const session = await refreshSession(c.req.valid('json'));
    return c.json(session, 200);
  })
  .openapi(logoutSessionRoute, async (c) => {
    const result = await logoutSession(c.req.valid('json'));
    return c.json(result, 200);
  })
  .openapi(switchRoleRoute, async (c) => {
    const session = await switchAccountRole(c.req.header('authorization'), c.req.valid('json'));
    return c.json(session, 200);
  })
  .openapi(activateCustomerRoleRoute, async (c) => {
    const session = await activateCustomerRole(c.req.header('authorization'), c.req.valid('json'));
    return c.json(session, 201);
  })
  .openapi(activateExecutorRoleRoute, async (c) => {
    const session = await activateExecutorRole(c.req.header('authorization'), c.req.valid('json'));
    return c.json(session, 201);
  });
