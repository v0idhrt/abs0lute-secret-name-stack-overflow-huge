import { randomUUID } from 'node:crypto';
import type {
  AllowedDealFormat,
  CollaborationProposal,
  MarketplaceOrder,
  OrderBid,
  OrderChatMessage,
  OrderChatThread,
  OrderPublicationLifecycle,
} from '@app/shared';
import {
  getMatchingRepository,
  type StoredOrderChatThread,
  toPublicThread,
} from './matching.repository';

export async function findOrderThreadForCollaboration(
  threadId: string,
): Promise<StoredOrderChatThread | null> {
  return getMatchingRepository().findOrderThreadById(threadId);
}

export async function listOrderThreadsBySessionForCollaboration(
  sessionId: string,
): Promise<StoredOrderChatThread[]> {
  const all = await getMatchingRepository().listOrderThreads();
  return all.filter((thread) => thread.sessionId === sessionId);
}

export async function appendSystemMessageToOrderThread(input: {
  threadId: string;
  body: string;
  dealId?: string | null;
}): Promise<OrderChatThread | null> {
  const repository = getMatchingRepository();
  const existing = await repository.findOrderThreadById(input.threadId);
  if (!existing) {
    return null;
  }
  const nowIso = new Date().toISOString();
  const sysMessage: OrderChatMessage = {
    id: `message-${randomUUID()}`,
    threadId: existing.id,
    senderUserId: 'system',
    senderRole: 'system',
    senderName: 'Система сопровождения',
    body: input.body,
    isSystem: true,
    createdAt: nowIso,
  };
  const saved = await repository.saveOrderThread({
    ...existing,
    dealId: input.dealId === undefined ? existing.dealId : input.dealId,
    messages: [...existing.messages, sysMessage],
    updatedAt: nowIso,
  });
  return toPublicThread(saved);
}

export async function listProjectBidsAndProposalsForCollaboration(
  businessProfileId: string,
  sessionId: string,
): Promise<{
  order: MarketplaceOrder | null;
  bids: OrderBid[];
  proposals: CollaborationProposal[];
}> {
  const repository = getMatchingRepository();
  const order = await repository.findMarketplaceOrderBySessionId(sessionId);
  const bids = order
    ? await repository.listOrderBidsByOrderId(order.id)
    : await repository.listOrderBidsBySessionId(sessionId);
  const proposals = await repository.listProposalsBySessionId(businessProfileId, sessionId);
  return { order, bids, proposals };
}

export async function resolveProjectAllowedDealFormat(
  businessProfileId: string,
  sessionId: string,
  contractorId?: string,
): Promise<AllowedDealFormat> {
  const repository = getMatchingRepository();
  const order = await repository.findMarketplaceOrderBySessionId(sessionId);
  if (order?.allowedDealFormat === 'safe_deal_only') {
    return 'safe_deal_only';
  }
  if (contractorId) {
    const proposal = await repository.findProposalBySessionAndContractor(
      businessProfileId,
      sessionId,
      contractorId,
    );
    if (proposal?.allowedDealFormat === 'safe_deal_only') {
      return 'safe_deal_only';
    }
  }
  return 'any';
}

export function deriveOrderPublicationLifecycle(
  order: MarketplaceOrder | null,
): OrderPublicationLifecycle {
  if (!order) {
    return 'draft';
  }
  if (order.publicationLifecycle) {
    return order.publicationLifecycle;
  }
  if (order.status === 'draft') {
    return 'draft';
  }
  if (order.status === 'paused' || order.status === 'contractor_selected') {
    return 'paused';
  }
  if (order.status === 'closed') {
    return 'closed';
  }
  return 'published';
}

export async function hasContractorFullTzAccess(input: {
  businessProfileId: string;
  sessionId: string;
  contractorId: string;
}): Promise<boolean> {
  const repository = getMatchingRepository();
  const order = await repository.findMarketplaceOrderBySessionId(input.sessionId);
  if (order) {
    const mode = order.disclosure.fullTzAccessMode;
    if (mode === 'public_on_marketplace' || mode === undefined) {
      return true;
    }
    if (order.disclosure.grantedContractorIds?.includes(input.contractorId)) {
      return true;
    }
  }
  const proposal = await repository.findProposalBySessionAndContractor(
    input.businessProfileId,
    input.sessionId,
    input.contractorId,
  );
  if (proposal && proposal.status !== 'withdrawn') {
    if (proposal.grantFullTzAccess === false) {
      return false;
    }
    return true;
  }
  return !order;
}

export async function applyPrimaryContractorSelectionOnMatching(input: {
  businessProfileId: string;
  sessionId: string;
  primaryContractorId: string;
  closeOrder: boolean;
  dealId: string | null;
  threadId: string;
}): Promise<void> {
  const repository = getMatchingRepository();
  const nowIso = new Date().toISOString();

  const order = await repository.findMarketplaceOrderBySessionId(input.sessionId);
  if (order) {
    await repository.saveMarketplaceOrder({
      ...order,
      status: input.closeOrder ? 'closed' : 'contractor_selected',
      publicationLifecycle: input.closeOrder ? 'closed' : 'paused',
      updatedAt: nowIso,
    });
  }

  const bids = order
    ? await repository.listOrderBidsByOrderId(order.id)
    : await repository.listOrderBidsBySessionId(input.sessionId);
  for (const bid of bids) {
    if (bid.contractorId === input.primaryContractorId) {
      if (bid.status !== 'withdrawn' && bid.status !== 'rejected') {
        await repository.saveOrderBid({
          ...bid,
          status: input.closeOrder ? 'converted_to_project' : 'selected',
          updatedAt: nowIso,
        });
      }
    } else if (
      bid.status === 'sent' ||
      bid.status === 'under_review' ||
      bid.status === 'in_discussion'
    ) {
      await repository.saveOrderBid({
        ...bid,
        status: 'other_contractor_selected',
        terminationReason: 'Заказчик выбрал другого основного исполнителя по проекту',
        updatedAt: nowIso,
      });
    }
  }

  const proposals = await repository.listProposalsBySessionId(
    input.businessProfileId,
    input.sessionId,
  );
  for (const proposal of proposals) {
    if (proposal.contractorId === input.primaryContractorId) {
      if (proposal.status !== 'withdrawn' && proposal.status !== 'declined') {
        await repository.updateProposal(proposal.id, { status: 'accepted' });
      }
    } else if (
      proposal.status === 'sent' ||
      proposal.status === 'viewed' ||
      proposal.status === 'interested'
    ) {
      await repository.updateProposal(proposal.id, { status: 'other_contractor_selected' });
    }
  }

  const thread = await repository.findOrderThreadById(input.threadId);
  if (thread && input.dealId) {
    await repository.saveOrderThread({
      ...thread,
      dealId: input.dealId,
      contextKind: 'deal',
      updatedAt: nowIso,
    });
  }
}

export async function resumeProjectSearchOnMatching(input: {
  businessProfileId: string;
  sessionId: string;
  cancelledContractorId: string | null;
  reopenMarketplaceOrder: boolean;
}): Promise<void> {
  const repository = getMatchingRepository();
  const nowIso = new Date().toISOString();

  const order = await repository.findMarketplaceOrderBySessionId(input.sessionId);
  if (order && input.reopenMarketplaceOrder) {
    await repository.saveMarketplaceOrder({
      ...order,
      status: 'open',
      publicationLifecycle: 'published',
      updatedAt: nowIso,
    });
  }

  const bids = order
    ? await repository.listOrderBidsByOrderId(order.id)
    : await repository.listOrderBidsBySessionId(input.sessionId);
  for (const bid of bids) {
    if (input.cancelledContractorId && bid.contractorId === input.cancelledContractorId) {
      if (bid.status === 'selected' || bid.status === 'converted_to_project') {
        await repository.saveOrderBid({
          ...bid,
          status: 'rejected',
          terminationReason: 'Выбор исполнителя отменён, поиск возобновлён заказчиком',
          updatedAt: nowIso,
        });
      }
    } else if (bid.status === 'other_contractor_selected') {
      await repository.saveOrderBid({
        ...bid,
        status: 'in_discussion',
        terminationReason: null,
        updatedAt: nowIso,
      });
    }
  }

  const proposals = await repository.listProposalsBySessionId(
    input.businessProfileId,
    input.sessionId,
  );
  for (const proposal of proposals) {
    if (input.cancelledContractorId && proposal.contractorId === input.cancelledContractorId) {
      if (proposal.status === 'accepted') {
        await repository.updateProposal(proposal.id, { status: 'declined' });
      }
    } else if (proposal.status === 'other_contractor_selected') {
      await repository.updateProposal(proposal.id, { status: 'interested' });
    }
  }

  const threads = await listOrderThreadsBySessionForCollaboration(input.sessionId);
  for (const thread of threads) {
    if (input.cancelledContractorId && thread.contractorId === input.cancelledContractorId) {
      await repository.saveOrderThread({
        ...thread,
        dealId: null,
        contextKind: thread.bidId ? 'marketplace_bid' : 'collaboration_proposal',
        updatedAt: nowIso,
      });
    }
  }
}
