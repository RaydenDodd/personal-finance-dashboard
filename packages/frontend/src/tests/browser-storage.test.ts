/// <reference types="vitest/jsdom" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('browser storage test environment', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => vi.restoreAllMocks());

  it('uses the jsdom browser stores instead of Node process storage', () => {
    expect(localStorage).toBe(jsdom.window.localStorage);
    expect(sessionStorage).toBe(jsdom.window.sessionStorage);
    expect(localStorage).toBeInstanceOf(Storage);
    expect(sessionStorage).toBeInstanceOf(Storage);
    localStorage.setItem('fixture', 'local');
    expect(window.localStorage.getItem('fixture')).toBe('local');
    expect(sessionStorage.getItem('fixture')).toBeNull();
    expect(localStorage.key(0)).toBe('fixture');
    expect(localStorage.length).toBe(1);
  });

  it('supports browser Storage prototype spies used by quota/error tests', () => {
    const failure = new DOMException('fixture quota', 'QuotaExceededError');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw failure;
    });
    expect(() => localStorage.setItem('fixture', 'value')).toThrow(failure);
    expect(() => sessionStorage.setItem('fixture', 'value')).toThrow(failure);
  });
});
