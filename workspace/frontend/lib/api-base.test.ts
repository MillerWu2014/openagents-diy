import { describe, expect, it } from 'vitest';
import { getApiBaseUrl, getProjectPreviewUrl } from './api-base';
describe('local desktop transport', () => {
  it('defaults to this computer', () => expect(getApiBaseUrl('')).toBe('http://127.0.0.1:18765'));
  it('normalizes explicitly configured LAN endpoints', () => expect(getApiBaseUrl('http://192.168.1.24:18765/')).toBe('http://192.168.1.24:18765'));
  it('keeps project previews on the local API', () => expect(getProjectPreviewUrl('/v1/preview/test', '/wsapi')).toBe('http://127.0.0.1:18765/v1/preview/test'));
});
