export { resetAuthRepository } from './auth.repository';
export { authRoutes } from './auth.routes';
export { seedDemoUsers } from './auth.seed';
export {
  activateCustomerRole,
  activateExecutorRole,
  type CustomerContactInfo,
  findCustomerContactById,
  findExecutorById,
  findExpertById,
  getCurrentUserFromHeader,
  listExpertUsers,
  switchAccountRole,
  updateExecutorContacts,
} from './auth.service';
