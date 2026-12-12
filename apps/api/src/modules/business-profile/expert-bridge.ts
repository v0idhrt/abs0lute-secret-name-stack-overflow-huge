import type { BusinessDocument, BusinessProfile, BusinessSystem } from '@app/shared';
import { getBusinessProfileRepository } from './business-profile.repository';

export interface CustomerWorkspaceSnapshotForExpert {
  profile: BusinessProfile;
  systems: BusinessSystem[];
  documents: BusinessDocument[];
}

export async function getCustomerWorkspaceSnapshotByUserId(
  customerUserId: string,
): Promise<CustomerWorkspaceSnapshotForExpert | null> {
  const workspace = await getBusinessProfileRepository().getWorkspaceByUserId(customerUserId);
  if (!workspace.profile) {
    return null;
  }
  return {
    profile: workspace.profile,
    systems: workspace.systems,
    documents: workspace.documents,
  };
}
