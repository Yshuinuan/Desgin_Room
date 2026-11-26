import { describe, expect, it } from 'vitest';

import { serviceUrl } from './settingsRepo';

describe('AI 服务地址（P6b 文案收口）', () => {
  it('合法 http/https 地址归一化并去掉末尾斜杠', () => {
    expect(serviceUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(serviceUrl('http://127.0.0.1:8080/v1')).toBe('http://127.0.0.1:8080/v1');
  });

  it('非法地址统一给中文提示', () => {
    for (const input of [
      '',
      '   ',
      'not a url',
      'ftp://api.example.com',
      'https://user:pass@api.example.com',
      'https://api.example.com?x=1',
      'https://api.example.com#hash',
    ]) {
      expect(() => serviceUrl(input), input).toThrow('请输入有效的服务地址');
    }
  });
});
