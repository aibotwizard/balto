const FAILURES = ['not_signed_in', 'not_visible', 'reader_out_of_date', 'gitlab_unavailable'];
export function isFailure(value) {
    return typeof value === 'object' && value !== null && FAILURES.includes(value.kind ?? '');
}
