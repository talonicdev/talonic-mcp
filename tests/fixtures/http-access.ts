import type { CreateRequestHandlerOptions } from "../../src/http-server"

const off = async () => false

// No test credential should reach the hosted API. A test can explicitly
// select a real probe with undefined and substitute its own fetch.
export const offlineAccess = {
  growthAccess: off,
  contractsAccess: off,
  apAccess: off,
  docGenAccess: off,
  partiesAccess: off,
  reviewAccess: off,
  casesAccess: off,
  portfolioAccess: off,
  processesAccess: off,
  specAuthoringAccess: off,
  integrationsAccess: off,
  teamAdminAccess: off,
  recordsAdminAccess: off,
  workspaceAccess: off,
  agentTasksAccess: off,
  decisionTasksAccess: off,
  threadAccess: off,
  threadKeyLacksScope: off,
  agentTurnsAccess: off,
  myDataAccess: off,
  appsToolsetAccess: off,
  miningAccess: off,
  masterRecordsAccess: off,
  submissionsAccess: off,
  priceBaselineAccess: off,
  operationsAccess: async () => [],
  dataProductsAccess: off,
  dataPoliciesAccess: off,
  workspaceDataAccess: off,
  schemaReviewAccess: off,
  appWorkflowGroups: async () => [],
  adminAgentTaskAccess: off,
  aiPolicyAdminAccess: off,
  toolGroupsAccess: async () => [],
  tokenAccepted: async () => true,
} satisfies Required<CreateRequestHandlerOptions>
