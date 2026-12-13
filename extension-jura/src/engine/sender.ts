// JR-4: whether a message comes from a page of this extension. A web page, a tab's script and
// anything else get no answer from the service worker.
export function fromOwnPage(sender: { id?: string; url?: string }, id: string): boolean {
  return sender.id === id && (sender.url ?? '').startsWith(`chrome-extension://${id}/`);
}
