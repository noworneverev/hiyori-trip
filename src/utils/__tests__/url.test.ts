import { describe, it, expect } from 'vitest';
import {
  sanitizeExternalUrl,
  sanitizeSafeImageDownloadUrl,
  isCloudinaryResUrl,
  sanitizeTelHref,
} from '../url';

describe('url security helpers', () => {
  it('blocks dangerous protocols and allows clean HTTP(S) external URLs', () => {
    expect(sanitizeExternalUrl('https://example.com/trip?a=1')).toBe('https://example.com/trip?a=1');
    expect(sanitizeExternalUrl('http://example.com')).toBe('http://example.com/');
    expect(sanitizeExternalUrl('//example.com/path')).toBe('https://example.com/path');
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('JAVASCRIPT:alert(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('//javascript:alert(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(sanitizeExternalUrl('vbscript:msgbox(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('file:///etc/passwd')).toBeUndefined();
    expect(sanitizeExternalUrl('/relative/path')).toBeUndefined();
  });

  it('strictly allowlists image download URLs and blocks XSS URIs', () => {
    expect(sanitizeSafeImageDownloadUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(
      'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    );
    expect(sanitizeSafeImageDownloadUrl('data:image/webp;base64,UklGRh4AAABXRUJQ')).toBe(
      'data:image/webp;base64,UklGRh4AAABXRUJQ'
    );
    expect(sanitizeSafeImageDownloadUrl('blob:https://hiyori.app/1234-5678')).toBe(
      'blob:https://hiyori.app/1234-5678'
    );
    expect(sanitizeSafeImageDownloadUrl('https://res.cloudinary.com/demo/image/upload/sample.jpg')).toBe(
      'https://res.cloudinary.com/demo/image/upload/sample.jpg'
    );
    expect(sanitizeSafeImageDownloadUrl('javascript:alert(document.cookie)')).toBeUndefined();
    expect(sanitizeSafeImageDownloadUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeUndefined();
    expect(sanitizeSafeImageDownloadUrl('data:text/html;base64,PHNjcmlwdD4=')).toBeUndefined();
  });

  it('verifies Cloudinary host strictly by hostname rather than substring match', () => {
    expect(isCloudinaryResUrl('https://res.cloudinary.com/dk2ss0niy/image/upload/v1/a.jpg')).toBe(true);
    expect(isCloudinaryResUrl('https://evil.example/res.cloudinary.com/image/upload/a.jpg')).toBe(false);
    expect(isCloudinaryResUrl('https://res.cloudinary.com.evil.example/image/upload/a.jpg')).toBe(false);
    expect(isCloudinaryResUrl('javascript:res.cloudinary.com/upload/')).toBe(false);
  });

  it('sanitizes telephone links safely', () => {
    expect(sanitizeTelHref('+81 86-222-1234')).toBe('tel:+8186-222-1234');
    expect(sanitizeTelHref('javascript:alert(1)')).toBe('tel:(1)');
    expect(sanitizeTelHref('no-digits')).toBe('#');
  });
});
