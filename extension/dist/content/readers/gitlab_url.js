export function gitlabPageOf(base, link) {
    let url;
    let root;
    try {
        url = new URL(link);
        root = new URL(base);
    }
    catch {
        return null;
    }
    if (url.origin.toLowerCase() !== root.origin.toLowerCase())
        return null;
    const prefix = root.pathname.replace(/\/+$/, '');
    const path = url.pathname;
    if (prefix && path.toLowerCase() !== prefix.toLowerCase() && !path.toLowerCase().startsWith(`${prefix.toLowerCase()}/`))
        return null;
    const rest = decodeURIComponent(path.slice(prefix.length));
    const mr = /^\/(.+?)\/-\/merge_requests\/(\d+)(?:\/.*)?$/.exec(rest);
    if (mr && Number(mr[2]) >= 1)
        return { kind: 'merge_request', projectPath: mr[1], iid: Number(mr[2]) };
    const list = /^\/(.+?)\/-\/merge_requests\/?$/.exec(rest);
    if (list)
        return { kind: 'overview', projectPath: list[1] };
    return null;
}
