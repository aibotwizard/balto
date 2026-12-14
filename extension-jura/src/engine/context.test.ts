import { describe, expect, it } from 'vitest';
import { jiraPage, projectOf } from './context';

describe('the Jira a tab shows (JA-01.6)', () => {
  it('JA-01.6: the address of a Jira page says where the Jira is, with its context path, and the project it shows', () => {
    expect(jiraPage('https://example.com/jira/browse/ATK-12')).toEqual({ base: 'https://example.com/jira', project: 'ATK', board: null });
    expect(jiraPage('https://tracker.example.com/browse/ATK')).toEqual({ base: 'https://tracker.example.com', project: 'ATK', board: null });
    expect(jiraPage('http://tracker.example.com:8080/projects/OPS_2/issues/OPS_2-7?filter=allopenissues')).toEqual({ base: 'http://tracker.example.com:8080', project: 'OPS_2', board: null });
    expect(jiraPage('https://example.com/a/jira/secure/RapidBoard.jspa?rapidView=7&projectKey=ATK')).toEqual({ base: 'https://example.com/a/jira', project: 'ATK', board: 7 });
    expect(jiraPage('https://example.com/jira/secure/RapidBoard.jspa?rapidView=7&selectedIssue=SEC-3')).toEqual({ base: 'https://example.com/jira', project: 'SEC', board: 7 });
    expect(jiraPage('https://example.com/jira/projects/ATK/boards/3')).toEqual({ base: 'https://example.com/jira', project: 'ATK', board: 3 });
    expect(jiraPage('https://example.com/jira/issues/?jql=project%20%3D%20%22ATK%22%20AND%20status%20%3D%20Open')).toEqual({ base: 'https://example.com/jira', project: 'ATK', board: null });
  });

  it('JA-01.6: a Jira page that names no project still says where the Jira is', () => {
    expect(jiraPage('https://example.com/jira/secure/Dashboard.jspa')).toEqual({ base: 'https://example.com/jira', project: null, board: null });
    expect(jiraPage('https://example.com/secure/RapidBoard.jspa?rapidView=12')).toEqual({ base: 'https://example.com', project: null, board: 12 });
    expect(jiraPage('https://example.com/jira/issues/?filter=-1')).toEqual({ base: 'https://example.com/jira', project: null, board: null });
  });

  it('JA-01.6: an address that is not a page of a Jira says nothing', () => {
    for (const url of [undefined, '', 'not an address', 'chrome://extensions', 'https://example.com/', 'https://example.com/pricing', 'https://example.com/browse/shoes', 'https://example.com/projects/12', 'https://example.com/secure/checkout', 'https://example.com/issues/', 'https://example.com/a/b/c/browse/ATK-1', 'file:///browse/ATK-1']) expect(jiraPage(url), String(url)).toBeNull();
  });

  it('JA-01.7: in your Jira, a page names its project; a page elsewhere names none', () => {
    const base = 'https://example.com/jira';
    expect(projectOf(`${base}/browse/ATK-12`, base)).toBe('ATK');
    expect(projectOf(`${base}/projects/OPS/summary`, base)).toBe('OPS');
    expect(projectOf(`${base}/secure/RapidBoard.jspa?rapidView=7`, base)).toBeNull();
    expect(projectOf('https://example.com/jiraother/browse/ATK-1', base)).toBeNull();
    expect(projectOf('https://evil.example/jira/browse/ATK-1', base)).toBeNull();
    expect(projectOf(undefined, base)).toBeNull();
  });
});
