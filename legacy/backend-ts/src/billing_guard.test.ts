import { describe, expect, it } from 'vitest';
import { guardBilling, shouldCutOff, type Billing } from './billing_guard';

function fakeBilling(enabled: boolean) {
  const calls: string[] = [];
  const billing: Billing = {
    isEnabled: async () => enabled,
    disable: async (project) => void calls.push(project),
  };
  return { billing, calls };
}

// Constitution article 24: billing switches off by itself when a cost appears.
describe('billing guard', () => {
  it('cuts off only when the cost is above the budget', () => {
    expect(shouldCutOff({ costAmount: 1.2, budgetAmount: 1 })).toBe(true);
    expect(shouldCutOff({ costAmount: 1, budgetAmount: 1 })).toBe(false);
    expect(shouldCutOff({ costAmount: 0, budgetAmount: 1 })).toBe(false);
    expect(shouldCutOff({})).toBe(false);
  });

  it("a cost above the budget removes the project's billing account", async () => {
    const { billing, calls } = fakeBilling(true);
    expect(await guardBilling({ costAmount: 1.01, budgetAmount: 1 }, 'balto-64c06', billing)).toBe('cut_off');
    expect(calls).toEqual(['balto-64c06']);
  });

  it('a cost within the budget does nothing', async () => {
    const { billing, calls } = fakeBilling(true);
    expect(await guardBilling({ costAmount: 0.5, budgetAmount: 1 }, 'balto-64c06', billing)).toBe('within_budget');
    expect(calls).toEqual([]);
  });

  it('a second alert after the cut-off changes nothing', async () => {
    const { billing, calls } = fakeBilling(false);
    expect(await guardBilling({ costAmount: 5, budgetAmount: 1 }, 'balto-64c06', billing)).toBe('already_off');
    expect(calls).toEqual([]);
  });
});
