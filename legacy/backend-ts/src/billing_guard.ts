// The cut-off that keeps Balto at zero cost (constitution article 24). The budget of 1 US dollar
// publishes to the Pub/Sub topic "billing-alerts"; when the cost has passed the budget, this
// removes the project's billing account, which stops everything billable.
// It follows Google's guide "Disable billing usage with notifications".
import { GoogleAuth } from 'google-auth-library';

export type BudgetMessage = { costAmount?: number; budgetAmount?: number };

/** Pure: cut off only when the cost is known and above the budget. */
export function shouldCutOff(message: BudgetMessage): boolean {
  return typeof message.costAmount === 'number' && typeof message.budgetAmount === 'number' && message.costAmount > message.budgetAmount;
}

export type Billing = {
  isEnabled(projectId: string): Promise<boolean>;
  disable(projectId: string): Promise<void>;
};

/** Returns what it did, for the log. Running it twice changes nothing more. */
export async function guardBilling(message: BudgetMessage, projectId: string, billing: Billing): Promise<'within_budget' | 'already_off' | 'cut_off'> {
  if (!shouldCutOff(message)) return 'within_budget';
  if (!(await billing.isEnabled(projectId))) return 'already_off';
  await billing.disable(projectId);
  return 'cut_off';
}

/** The Cloud Billing API. The function's service account needs the role "Project Billing Manager". */
export function cloudBilling(): Billing {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-billing', 'https://www.googleapis.com/auth/cloud-platform'] });
  const url = (projectId: string) => `https://cloudbilling.googleapis.com/v1/projects/${projectId}/billingInfo`;
  return {
    async isEnabled(projectId) {
      const client = await auth.getClient();
      const response = await client.request<{ billingEnabled?: boolean }>({ url: url(projectId) });
      return response.data.billingEnabled === true;
    },
    async disable(projectId) {
      const client = await auth.getClient();
      await client.request({ url: url(projectId), method: 'PUT', data: { billingAccountName: '' } });
    },
  };
}
