export function requireSafeTestDatabaseUrl(value) {
  if (!value) throw new Error('A disposable test database URL is required');
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !/^\/library_test_[a-f0-9]{32}$/.test(url.pathname)) {
    throw new Error('Tests require an isolated library_test_<32 hex characters> database');
  }
  return value;
}
