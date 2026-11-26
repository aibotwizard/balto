// Click listeners (C3, UC-24 A2). A click on one of GitLab's own controls is never a result: it
// only starts a new read, and what GitLab shows afterwards is what gets reported.
import { changingControl, type ChangingControl } from '../readers/gitlab_controls.js';

export function watchClicks(doc: Document, onClick: (control: ChangingControl) => void): void {
  // Capture phase: GitLab may stop the event before it reaches the document.
  doc.addEventListener(
    'click',
    (event) => {
      const control = event.target instanceof Element ? changingControl(event.target) : null;
      if (control) onClick(control);
    },
    true,
  );
}
