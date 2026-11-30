// The lifecycle as a line of stages (UC-32 A1, UC-34): a tick in the stages behind, a wheel in a
// stage that holds an MR, an empty ring ahead. The engine says where each stage stands and how
// many MRs it holds; this only draws it.
import type { Stage, Step } from '../engine/tree';
import { h } from './dom';
import { icon } from './icons';

export const STAGE_WORDS: Record<Stage, string> = { draft: 'Draft', checks: 'Pipeline', review: 'Review', author: 'Author', ready: 'Ready' };
const STAGE_HINT: Record<Stage, string> = { draft: 'Draft: no clock runs', checks: 'The pipeline holds it', review: 'With the reviewers, or waiting for one to be set', author: 'Back with its author', ready: 'Approved: ready to merge' };

export type LifeOptions = {
  /** Show how many MRs a stage holds: for a ticket and for a whole list. Without it the line is one MR's. */
  counts: boolean;
  /** Draw a tick in the stages behind. Not for a whole list, where no stage is "behind". */
  ticks?: boolean;
  /** The stages are buttons: the one picked, and what a click does (UC-34). */
  selected?: Stage | null;
  pick?: (stage: Stage) => void;
};

/** "1 in Pipeline, 2 in Review": where MRs are, in words. */
export const whereWords = (steps: Step[]): string => steps.filter((s) => s.count > 0).map((s) => `${s.count} in ${STAGE_WORDS[s.stage]}`).join(', ') || 'no open MR';

export function lifeView(steps: Step[], label: string, o: LifeOptions): HTMLElement {
  return h(
    'ol',
    { class: o.pick ? 'life pickable' : 'life', 'aria-label': label },
    ...steps.map((step) => {
      const at = step.at === 'behind' && o.ticks === false ? 'ahead' : step.at;
      const hint = o.counts && step.count > 0 ? `${step.count} ${step.count === 1 ? 'MR' : 'MRs'} · ${STAGE_HINT[step.stage]}` : STAGE_HINT[step.stage];
      const picked = o.pick !== undefined && o.selected === step.stage;
      const parts = [
        h(
          'span',
          { class: `stepdot lvl-${step.level}` },
          at === 'now' ? h('span', { class: 'wheel' }, icon('wheel', { size: 22 })) : null,
          at === 'behind' ? icon('check', { size: 10 }) : null,
          at === 'now' && o.counts ? h('span', { class: 'stepcount' }, String(step.count)) : null,
        ),
        h('span', { class: 'steplabel' }, STAGE_WORDS[step.stage]),
      ];
      const pick = o.pick;
      return h(
        'li',
        { class: picked ? `step ${at} picked` : `step ${at}`, 'aria-current': at === 'now' && !o.counts ? 'step' : null, title: hint },
        ...(pick
          ? [h('button', { type: 'button', class: 'stepbtn', 'aria-pressed': String(picked), 'aria-label': `${STAGE_WORDS[step.stage]}: ${step.count} ${step.count === 1 ? 'MR' : 'MRs'}`, 'data-fid': `stage-${step.stage}`, disabled: step.count === 0 && !picked, onclick: () => pick(step.stage) }, ...parts)]
          : parts),
      );
    }),
  );
}
