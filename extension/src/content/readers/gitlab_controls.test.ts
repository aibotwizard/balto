// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { changingControl, csrfTokenOf } from './gitlab_controls.js';

const page = (html: string): Document => {
  document.head.innerHTML = '';
  document.body.innerHTML = html;
  return document;
};
const at = (selector: string): Element => document.querySelector(selector) as Element;

describe('T1.14: which of GitLab\'s own controls change an MR', () => {
  it('UC-24 A2: "Mark as ready", "Mark as draft", approve, submit review, re-request review and merge are recognised', () => {
    page(`
      <button id="a" data-testid="approve-button"><span class="gl-button-text">Approve</span></button>
      <button id="b"><span id="b2">Mark as ready</span></button>
      <ul><li><button id="c" role="menuitem"> Mark as draft </button></li></ul>
      <button id="d" data-testid="submit-review-button">Submit review</button>
      <button id="e" aria-label="Re-request review"><svg id="e2"></svg></button>
      <button id="f" data-testid="merge-button">Merge</button>
      <button id="g">Set to auto-merge</button>
      <button id="h">Revoke approval</button>`);
    expect(changingControl(at('#a span'))).toBe('approve');
    expect(changingControl(at('#b2'))).toBe('mark_ready');
    expect(changingControl(at('#c'))).toBe('mark_draft');
    expect(changingControl(at('#d'))).toBe('submit_review');
    expect(changingControl(at('#e2'))).toBe('rerequest_review');
    expect(changingControl(at('#f'))).toBe('merge');
    expect(changingControl(at('#g'))).toBe('merge');
    expect(changingControl(at('#h'))).toBe('approve');
  });

  it('UC-24 A2: other controls, plain text and the Balto panel itself are not', () => {
    page('<button id="a">Edit</button><p id="b">Approve</p><a id="c" href="#">Merge requests</a><balto-panel id="d"></balto-panel><button id="e">Approve and merge the docs</button>');
    for (const id of ['a', 'b', 'c', 'd', 'e']) expect(changingControl(at(`#${id}`))).toBeNull();
  });

  it('the page states its CSRF token, or the reader has none', () => {
    page('<p></p>');
    expect(csrfTokenOf(document)).toBeNull();
    document.head.innerHTML = '<meta name="csrf-token" content="tok-123">';
    expect(csrfTokenOf(document)).toBe('tok-123');
  });
});
