// The views of Home (navigation, section 2): the reviewer's queue (R1), the author's own MRs (R2),
// and every open MR of the team, where a team starts and adds merge requests by hand.
import type { TabItem } from '../design_system';

export const HOME_TABS: TabItem[] = [
  { to: '/queue', label: 'Waiting on me' },
  { to: '/mine', label: 'My MRs' },
  { to: '/all', label: 'All merge requests' },
];
