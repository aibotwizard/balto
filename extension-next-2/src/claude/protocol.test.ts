import { describe, expect, it } from 'vitest';
import { codeOf, parseCode } from './protocol';

describe('The connection code (UC-37 step 1 and 2)', () => {
  it('UC-37: a code names the loopback address and carries the secret', () => {
    const code = codeOf('http://127.0.0.1:47616/', 's3cret_-Value');
    expect(code).toBe('http://127.0.0.1:47616#s3cret_-Value');
    expect(parseCode(` ${code}\n`)).toEqual({ base: 'http://127.0.0.1:47616', secret: 's3cret_-Value', pattern: 'http://127.0.0.1/*' });
    expect(parseCode('http://localhost:5001#abc')).toEqual({ base: 'http://localhost:5001', secret: 'abc', pattern: 'http://localhost/*' });
  });

  it('UC-37 E3: a code for another machine is no code, so a prompt can only go to this computer', () => {
    for (const bad of ['', 'hello', 'http://127.0.0.1:47616', 'http://127.0.0.1:47616#', 'https://127.0.0.1:47616#abc', 'http://example.test:47616#abc', 'http://127.0.0.1.example.test#abc', 'http://user@127.0.0.1:1#abc', 'http://127.0.0.1:1/path#abc', 'http://127.0.0.1:1?x=1#abc', 'http://127.0.0.1:1#a b']) {
      expect(parseCode(bad), bad).toBeNull();
    }
  });
});
