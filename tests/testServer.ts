// HTTP suites create and clean up fixtures. Never auto-discover a developer server.
export function testServerUrl(): string {
  const target = process.env.TEST_BASE_URL;
  if (!target) return "";
  const url = new URL(target);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error("TEST_BASE_URL must be an isolated test origin");
  }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      process.env.TEST_ALLOW_REMOTE_FIXTURES !== "true") {
    throw new Error("Remote fixture mutations require TEST_ALLOW_REMOTE_FIXTURES=true");
  }
  return url.origin;
}
