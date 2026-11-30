/**
 * The onboarding slice's public API. Another slice reaches the account,
 * service, provider and main-seat requests through this file, never through the
 * `api/` segments themselves.
 */
export { setupAccount, type SetupAccountInput } from './api/setup-account.ts';
export { setupAccountMutation } from './api/setup-account-queries.ts';
export { getServiceStatus } from './api/get-service-status.ts';
export { serviceStatusQuery } from './api/get-service-status-queries.ts';
export { installService } from './api/install-service.ts';
export { installServiceMutation } from './api/install-service-queries.ts';
export { applySetup } from './api/apply-setup.ts';
export { applySetupMutation } from './api/apply-setup-queries.ts';
export { getCapabilities, type Capabilities } from './api/get-capabilities.ts';
export { capabilitiesQuery, capabilitiesKeys } from './api/get-capabilities-queries.ts';
export { listProviderAccounts } from './api/list-provider-accounts.ts';
export { providerAccountsQuery, providerAccountKeys } from './api/list-provider-accounts-queries.ts';
export { createProviderAccount } from './api/create-provider-account.ts';
export { createProviderAccountMutation } from './api/create-provider-account-queries.ts';
export { startProviderLogin, type LoginAnswer, type LoginState } from './api/start-provider-login.ts';
export { startProviderLoginMutation } from './api/start-provider-login-queries.ts';
export { readProviderLogin } from './api/read-provider-login.ts';
export { providerLoginQuery } from './api/read-provider-login-queries.ts';
export { cancelProviderLogin } from './api/cancel-provider-login.ts';
export { cancelProviderLoginMutation } from './api/cancel-provider-login-queries.ts';
export { submitProviderLoginCode } from './api/submit-provider-login-code.ts';
export { submitProviderLoginCodeMutation } from './api/submit-provider-login-code-queries.ts';
export { getProviderCatalog } from './api/get-provider-catalog.ts';
export { providerCatalogQuery, providerCatalogKeys } from './api/get-provider-catalog-queries.ts';
export { getMainAgent } from './api/get-main-agent.ts';
export { mainAgentQuery, mainAgentKeys } from './api/get-main-agent-queries.ts';
export { renameMainAgent } from './api/rename-main-agent.ts';
export { renameMainAgentMutation } from './api/rename-main-agent-queries.ts';
export { getAgentConfig, type AgentConfig } from './api/get-agent-config.ts';
export { agentConfigQuery, agentConfigKeys } from './api/get-agent-config-queries.ts';
export { saveAgentConfig, type AgentConfigPatch } from './api/save-agent-config.ts';
export { saveAgentConfigMutation } from './api/save-agent-config-queries.ts';
export { accountDraftProblem, accountNameFrom, looksLikeEmail, MIN_PASSWORD } from './account-draft.ts';
export { firstOnboardingStep, type FirstOnboardingStep } from './onboarding-order.ts';
export type { ServiceStatus } from '@robotyard/contracts';
export { OnboardingPage } from './ui/onboarding-page.tsx';
export { SetupAgentPage } from './ui/setup-agent-page.tsx';
