# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Methods for the 3x-ui v3 client and inbound routes: enable and disable, bulk actions, fallbacks, export and import, WireGuard and HWID devices, external links and more.
- Methods for host groups, node mTLS and restarts, notification tests and API tokens.
- Methods for outbound subscriptions, geo data, routing tests and balancers, subscription balancers, REALITY watch, panel updates, certificate hashes and metrics.

### Fixed
- `getOnlineClients`, `getLastOnline`, `getClientIps`, `clearClientIps`, `resetClientTraffic` and `createBackup` failed with `404` on 3x-ui v3. They now use the v3 route and fall back to the old one on older panels.

### Changed
- Methods whose route 3x-ui v3 removed say so, and what to use instead, when they get a `404`. They are marked `@deprecated` in the types.

## [3.3.0] - 2026-12-13

### Fixed
- 🔴 **`updateClientWithCredentials` ignored `expiryTime` and `expiryDays: 0` while reporting success** - Only a non-zero `expiryDays` changed the expiry; anything else resent the client's current `expiryTime`. `expiryTime` is now sent as given (`0` = never expires), and `expiryDays: 0` also means never.

### Changed
- ⚠️ `updateClientWithCredentials` now returns `success: false`, without sending an update, when both `expiryTime` and `expiryDays` are passed (previously `expiryDays` was applied and `expiryTime` dropped) or when either is not a number.
- 📖 `index.d.ts` declares the new `UpdateClientOptions` type, which adds `expiryDays` to the options of `updateClientWithCredentials`.
- Releases publish to npm through Trusted Publishing, and `npm test` now runs the unit tests.

## [3.2.1] - 2026-08-30

### Fixed
- 🔴 **`getClientTrafficsByEmail` always failed with `404` on modern panels** - It only called the legacy `/panel/api/inbounds/getClientTraffics/:email` route, which newer 3x-ui panel versions have removed outright (confirmed against the current published Postman collection, which no longer lists it). It now tries the modern `/panel/api/clients/traffic/:email` route first and falls back to the legacy route on `404`, so both old and new panels work with no consumer code changes - just update the package. `getClientTrafficsById` has no modern equivalent route to fall back to, so it remains legacy-only and is now documented as such.
- 🐛 **`index.d.ts` documented the wrong constructor option name for panel-type detection** - The type definitions declared `panelVersion?: 'auto' | 'modern' | 'legacy'`, but the runtime constructor (`index.js`) has only ever read `options.panelType`. Passing `panelVersion` per the published types silently did nothing at runtime (panel type stayed `'auto'`), while the option that actually worked wasn't documented at all. Fixed `index.d.ts`, `README.md`, and both wiki copies to consistently document `panelType`.

## [3.2.0] - 2026-08-26

### Added
- 🆕 **`testOutbound(outbound, options)`** - Test connectivity through an outbound configuration via `/panel/api/xray/testOutbound`. The endpoint reads its body as `application/x-www-form-urlencoded` rather than JSON (a JSON body always fails with `"outbound parameter is required"`, regardless of field name or nesting) - the `outbound` field must hold the JSON-stringified outbound object. Accepts an object or a pre-stringified outbound, plus optional `allOutbounds` (to resolve `sockopt.dialerProxy` dependencies between outbounds) and `mode`. `freedom`/`blackhole`-type outbounds return `success: false` with a clear `error` since there's nothing to dial through - that's expected panel behavior, not a request failure. Reverse-engineered and verified against `ghcr.io/mhsanaei/3x-ui:v3.7.0`.

### Fixed
- 🔴 **Forced re-login could fail with a masking `403`** - When `_request()` classified a response as a stale session (`401`/`404`/HTML login page) and forced a re-login via `_retryAfterRelogin`, the axios instance still carried the *previous* session's cookie as a default header. Some panels' `/csrf-token` endpoint does not reissue a `Set-Cookie` when a cookie is already attached to the request, so `_getCsrfToken()` found nothing fresh to pair with the CSRF token and returned `null`. The retried `/login` POST then went out without `X-CSRF-Token` and the panel rejected it with `403` — masking the original error (e.g. a genuine `404`) behind an unrelated "login failed" exception. `login(forceRefresh)` now clears the stale cookie/CSRF token before the handshake, so a forced re-login always starts from a clean, anonymous state. Found via local Docker testing against `ghcr.io/mhsanaei/3x-ui:v3.7.0`.
- 🔴 **`addClientWithCredentials`/`updateClientWithCredentials` were broken on v3.x panels** - Both routed through the legacy `/panel/api/inbounds/addClient` and `/panel/api/inbounds/updateClient/:id` endpoints, which 3x-ui v3.x removed (see the Legacy API note below and `CLAUDE.md`). `addClientWithCredentials` threw an unhandled `404`; `updateClientWithCredentials` additionally called `JSON.parse()` unconditionally on `inbound.settings`, which v3.7.0+ panels return as an already-parsed object (not a JSON string), throwing `"[object Object]" is not valid JSON` before even reaching the dead route. Both now route through the Modern Client API (`addModernClient`/`/panel/api/clients/update/:email`), handle `settings` as either a string or object, and — since the Modern update endpoint replaces the whole client row rather than patching it — merge over the client's full current record (fetched via `getClient`) so untouched fields like `flow` are no longer silently cleared. The merged payload also drops the read-only numeric `id` and the `allowedIPs` field (string on read, array on write, for WireGuard peers), both of which the update endpoint rejects if round-tripped verbatim. `updateClientWithCredentials` now matches clients by UUID (`id`) or Trojan/Shadowsocks `password`, not just `id`. Found via local Docker testing against `ghcr.io/mhsanaei/3x-ui:v3.7.0`.
- 🔴 **`importDB` always failed with `403`** - It bypassed `_request()` entirely and called `this.api.post()` directly (to dodge `_request()`'s forced `Content-Type: application/json`, which collides with a multipart boundary), so it never got the `X-CSRF-Token` header this panel requires on non-GET requests. It now routes through `_request()`, passing the `FormData`'s own multipart headers as `extraHeaders` so they override the default JSON content type while still getting CSRF attachment and session recovery. Verified end-to-end (backup via the fixed `getDb()` below, successful re-import) against `ghcr.io/mhsanaei/3x-ui:v3.7.0`.
- 🔴 **`getDb()` silently corrupted the downloaded database** - The panel streams the raw SQLite file directly rather than wrapping it in the standard `{success, msg, obj}` envelope, and without `responseType: 'arraybuffer'`, axios's default UTF-8 text decoding is lossy for arbitrary binary content - confirmed on a live panel: a real DB download came back 10 bytes short and byte-different from the raw response, and the *pre-existing* validation logic (which assumed the envelope shape) threw `getDb: Invalid response format` on every call, meaning this method has likely never worked. It now forces `responseType: 'arraybuffer'` and decodes with latin1 (`'binary'`), which round-trips every byte value 1:1; verified byte-identical against a raw `arraybuffer` request. `_request()`/`_retryAfterRelogin()` gained an optional 5th `requestOptions` parameter to support this (and any future binary endpoint).
- 🐛 **`package.json`'s `files` array listed two nonexistent files** (`SECURITY.md`, `USAGE_EXAMPLES.md`) - removed. Confirmed via `npm pack --dry-run` that they were never actually in the published tarball; `publint` and a strict `tsc --noEmit` type-check of `index.d.ts` are both now part of the release checklist and pass clean.

### Changed
- ⬆️ **Minimum Node.js raised from 14/16 to 18** - `package.json engines.node` was inconsistently `>=16.0.0` while `README.md` claimed `>=14.0.0`; both now say `>=18.0.0`, matching the CI test matrix (`ci.yml`/`release.yml` now both test Node 18/20/22, dropping the long-EOL Node 16). `engines.npm` raised from `>=7.0.0` to `>=9.0.0` to match.
- ⬆️ **Dependencies updated to latest**: `axios` ^1.10.0 → ^1.20.0, `jest` ^29.7.0 → ^30.4.2, `eslint` ^9.0.0 → ^10.9.1, `@eslint/js` ^9.0.0 → ^10.9.1 (aligned with `eslint`). ESLint 10's stricter `recommended` config flagged 3 spots re-throwing an error without `{ cause }` - fixed, so the original error is now preserved for debugging instead of discarded.
- 🗑️ Removed **`dotenv`** and **`chai`** dev dependencies - both were unused (`dotenv`: no `require` anywhere in the codebase; `chai`: no assertions written against it, tests use Jest's built-in `expect`).

## [3.1.2] - 2026-06-30

### Fixed
- 🔴 **Session recovery for non-401 stale sessions** ([#10](https://github.com/iamhelitha/3xui-api-client/issues/10)) - Automatic re-login is no longer keyed strictly to HTTP `401`. Some 3x-ui forks reject a stale cookie session with `404` (the auth-gated route falls through to a generic not-found handler when not logged in) or by returning an HTML login page with `200`. The client now treats all three as a lost session and performs one bounded, backed-off forced re-login + retry — reusing the existing `maxLoginRetries` / `loginRetryBackoff` budget. Token auth is unchanged: a `401` still throws a clear "token invalid" error and a `404` surfaces unchanged as a genuine missing resource.
- 🐛 **`getClientIps(email)` now returns a real array** ([#12](https://github.com/iamhelitha/3xui-api-client/issues/12)) - The legacy panel returns `obj` as a JSON-encoded string (e.g. `'["1.2.3.4"]'`) rather than an actual array. The client now parses it internally so `obj` is always a `string[]` (empty array when the panel has no IP record), matching every other list-returning endpoint. The TypeScript signature is now `Promise<ModernApiResponse<string[]>>`.

### Changed
- 📖 **`getCPUHistory(bucket)` documentation/types corrected** ([#11](https://github.com/iamhelitha/3xui-api-client/issues/11)) - The previously documented `{ history: [{ timestamp, usage }] }` shape was assumed and never verified. The endpoint actually returns the standard `{ success, msg, obj }` envelope where `obj` is an array of exactly 60 `{ cpu: number; t: number }` points (`cpu` is a plain percentage number, `t` is epoch **seconds**; total span is `60 * bucket` seconds). The TypeScript signature is now `Promise<ModernApiResponse<Array<{ cpu: number; t: number }>>>`. No runtime change — the method already returned the real envelope.

## [3.1.1] - 2026-06-18

### Changed
- 📜 **License changed from MIT to Apache 2.0** - Adds an explicit patent grant/termination clause and stronger attribution requirements for derivative works.
- 🔍 Improved npm/GitHub discoverability - expanded `package.json` keywords and a more descriptive package description covering supported protocols (VLESS, VMess, Trojan, Shadowsocks, WireGuard, Reality).

### Fixed
- 🔴 **CRITICAL**: Removed the broken `index.mjs` ESM wrapper, which crashed with `Cannot find module './index.js'` in Next.js `output: 'standalone'` builds and other bundlers using static file tracing (esbuild, Rollup, Vite SSR). The wrapper's runtime `require('./index.js')` call was invisible to these tracers, so `index.js` was never included in the deployment bundle. `package.json` `exports` now route both `require` and `import` consumers directly to `index.js`, which resolves correctly everywhere since the package already declares `"type": "commonjs"`. The `serverExternalPackages` workaround is no longer needed. Closes [#8](https://github.com/iamhelitha/3xui-api-client/issues/8). Thanks to [@crimsonml](https://github.com/crimsonml) for the detailed report and root-cause analysis.

## [3.1.0] - 2026-06-15

### Added
- 🔄 **Dual Panel Support** - Automatic panel version detection (modern React v2.x+ vs legacy Vue v1.x) with seamless fallback during login. This is also configurable via the `panelType` constructor option (`auto`, `modern`, `legacy`).
- Comprehensive Phase C API test coverage and documentation consolidation.
- 🔢 **Automatic GB→Bytes Conversion** ([#6](https://github.com/iamhelitha/3xui-api-client/pull/6)) - `totalGB` values in `addClientWithCredentials`, `updateClientWithCredentials`, `addModernClient`, and `updateModernClient` are now automatically converted to bytes. Pass `totalGB: 100` and receive a proper 100 GB limit — no manual byte calculation needed. Includes safety warnings for suspiciously small values.
- 🔒 **`loginRetryBackoff` option** ([#7](https://github.com/iamhelitha/3xui-api-client/pull/7)) - Configurable delay (default **500 ms**) before each forced re-login on a `401` response. Prevents bursts of concurrent serverless cold starts from tripping fail2ban or 3x-ui login-rate limits. Set `loginRetryBackoff: 0` to disable.
- 📖 **Session Security documentation** ([#7](https://github.com/iamhelitha/3xui-api-client/pull/7)) - New README section covering plaintext cookie storage trade-offs per store type, deterministic session key design, and serverless / multi-instance hardening guidance.

### Fixed
- 🔴 **CRITICAL**: Fixed `updateUser` endpoint session breaking. Modifying admin credentials now automatically refreshes internal credentials and re-authenticates the session.
- Fixed `updateSetting` payload formatting by automatically merging updates with current settings before sending.
- Fixed `updateXrayConfig` to correctly accept and validate both configuration objects and JSON strings.
- 🐛 **Silent quota error** ([#6](https://github.com/iamhelitha/3xui-api-client/pull/6)) - Users passing `totalGB: 100` previously received a 100-byte limit instead of 100 GB. Closes [#5](https://github.com/iamhelitha/3xui-api-client/issues/5).
- Cleaned up obsolete testing scratch scripts.
- Fixed minor linting errors in `index.js`.

### Security
- Inline documentation added to `MemorySessionStore` and `DatabaseSessionStore` explicitly warning that session cookies (admin-equivalent credentials) are stored in plaintext and must be protected at the infrastructure level. Closes [#4](https://github.com/iamhelitha/3xui-api-client/issues/4).

## [3.0.1] - 2026-06-07

### Fixed
- Re-release as 3.0.1 — version 3.0.0 was previously published and unpublished, making it permanently blocked on npm.

## [3.0.0] - 2026-06-07

### Added
- 🔑 **API Token Authentication** — Pass `token` or `apiToken` in options to authenticate via Bearer token instead of cookie-based login. Resolves compatibility with 3x-ui v3.0.2+ where the legacy login mechanism changed. ([#1](https://github.com/iamhelitha/3xui-api-client/issues/1))
- 🆕 **Object-style constructor** — `new ThreeXUI(url, { username, password, token })` as an alternative to the positional `(url, user, pass)` signature.
- 📡 **48 new Modern API routes** (3x-ui v2.x/v3.x endpoints):
  - **Clients** (25 routes): `getClients`, `getPagedClients`, `getClient`, `getClientTraffic`, `getSubLinks`, `getClientLinks`, `addModernClient`, `updateModernClient`, `deleteModernClient`, `attachClientToInbounds`, `detachClientFromInbounds`, `resetAllModernClientTraffics`, `deleteDepletedModernClients`, bulk operations (`bulkAdjust`, `bulkDel`, `bulkCreate`, `bulkAttach`, `bulkDetach`, `bulkResetTraffic`), `resetModernClientTrafficByEmail`, `updateModernClientTrafficByEmail`, `getModernClientIps`, `clearModernClientIps`, `getOnlines`, `getModernLastOnline`
  - **Client Groups** (7 routes): `getGroups`, `getGroupEmails`, `createGroup`, `renameGroup`, `deleteGroup`, `bulkAddGroups`, `bulkRemoveGroups`
  - **Nodes** (9 routes): `getNodes`, `getNode`, `getNodeHistory`, `addNode`, `updateNode`, `deleteNode`, `setNodeEnable`, `testNode`, `probeNode`
  - **Custom Geo** (7 routes): `getCustomGeos`, `getGeoAliases`, `addCustomGeo`, `updateCustomGeo`, `deleteCustomGeo`, `downloadCustomGeo`, `updateAllCustomGeo`

### Changed
- Constructor signature extended to accept an options object as the second argument (fully backward compatible — existing `(url, user, pass)` usage is unchanged).
- `_request()` and `login()` skip cookie-based auth flow when a token is configured.
- `isSessionValid()` returns `true` immediately when token auth is active.

### Fixed
- ESLint errors (trailing whitespace, missing curly braces) introduced in new route additions.
- Indentation inconsistency in TypeScript declarations (`updateClientWithCredentials`).

### Backward Compatibility
- All existing `(url, username, password)` constructor calls continue to work without any changes.
- All 55 original API routes are unchanged.
- Verified against older 3x-ui servers — cookie-based login, session management, and all core routes function identically.

## [2.1.1] - 2025-11-30

### Fixed
- 🐛 **Login Response**: `login()` method now explicitly returns the `cookie` in the response object, making it easier to store sessions in databases.
- 🔧 **Configuration Auto-fix**: Automatically detects and fixes `PANEL_URL` configuration errors (removing trailing `/panel`) to prevent 404 errors.

### Documentation
- 📝 **Configuration Guide**: Added critical warning about `PANEL_URL` format in README.

## [2.1.0] - 2025-08-30

### Added
- 🔥 **Firestore Session Store Support** - Custom session handler for Firebase Firestore integration
- 📝 **Enhanced Wiki Documentation** - Comprehensive guides with real-world examples and integration patterns
- 🔍 **Client Identifier Clarification** - Clear documentation that 'email' field is an identifier, not a real email address

### Enhanced
- 📚 **Authentication Guide** - Added detailed session/cookie flow documentation and Firestore integration example
- 👥 **Client Management Guide** - Clarified email field semantics and added identifier generation examples  
- 🛠️ **Inbound Management Guide** - Added protocol-specific authentication method explanations
- 🏠 **Home Documentation** - Improved navigation and cross-references between guides

### Documentation
- **Session Management**: Added comprehensive Firestore adapter example with cleanup patterns
- **API Flow Clarification**: Documented that all API calls automatically include stored session cookies
- **Client Identifiers**: Clarified that 'email' fields use random strings (e.g., '5yhuih4hg93') for privacy
- **Integration Examples**: Enhanced web integration patterns for Express.js and Next.js
- **Security Best Practices**: Consolidated security guidance in Authentication Guide

### Removed
- Removed any references to email generation functionality for clarity
- Cleaned up duplicate content across wiki files

### Fixed
- Corrected misconceptions about email field usage in 3x-ui
- Improved consistency across documentation

## [2.0.0] - 2025-06-25

### Added
- 🎯 **Built-in Credential Generation System** - Automatic generation of random passwords, UUIDs, and client identifiers
- 🔧 **Advanced Session Management** - Intelligent session caching, automatic renewal, and multi-server support
- 🌐 **Web Integration Support** - Express.js and Next.js middleware for seamless web app integration
- 🛡️ **Enhanced Security Framework** - Input validation, security monitoring, and secure headers management
- 📦 **Modular Architecture** - New `src/` directory structure with specialized modules:
  - `CredentialGenerator.js` - Random credential generation utilities
  - `SessionManager.js` - Advanced session handling and caching
  - `WebMiddleware.js` - Express/Next.js integration helpers
  - `ProtocolBuilders.js` - Automated inbound configuration builders
  - `SecurityEnhancer.js` - Security validation and monitoring

### Enhanced
- 🔐 **Improved Authentication** - More robust session handling with automatic recovery
- 📊 **Better Error Handling** - Enhanced error messages and recovery mechanisms
- 🎨 **Developer Experience** - Improved TypeScript definitions and code documentation
- 🧪 **Testing Framework** - Updated test suite with better coverage and reliability
- 📝 **Documentation** - Comprehensive wiki updates with practical examples

### New Features
- **Credential Generation**:
  - Random password generation with customizable complexity
  - UUID v4 generation for unique client identifiers
  - Secure random string generation for API keys
  - Email-like identifier generation for client management

- **Session Management**:
  - Intelligent session caching with TTL support
  - Multi-server session handling
  - Automatic session renewal and cleanup
  - Database-ready session storage format

- **Web Integration**:
  - Express.js middleware for route protection
  - Next.js API route helpers
  - Automatic cookie management
  - Request/response transformation utilities

- **Protocol Builders**:
  - Automated VLESS configuration generation
  - VMess protocol setup helpers
  - Trojan and Shadowsocks builders
  - Reality and WireGuard configuration support

### Changed
- **Breaking Change**: Enhanced API structure with new module organization
- **Package Structure**: Moved from monolithic to modular architecture
- **Dependencies**: Updated to latest stable versions
- **Configuration**: Improved configuration options and defaults

### Security
- Enhanced input validation and sanitization
- Improved session security with automatic cleanup
- Better error handling to prevent information leakage
- Security monitoring and alerting capabilities

### Developer Experience
- Better TypeScript support with comprehensive type definitions
- Improved documentation with real-world examples
- Enhanced testing framework with automated validation
- ESLint configuration for code quality

### Performance
- Optimized session management with intelligent caching
- Reduced API call overhead through better request batching
- Improved memory usage with automatic cleanup
- Faster authentication flow with session reuse

## [1.0.0] - 2025-06-20

### Added
- Complete API client library for 3x-ui panel management
- Authentication with automatic session management
- Inbound management (5 methods): getInbounds, getInbound, addInbound, updateInbound, deleteInbound
- Client management (7 methods): addClient, updateClient, deleteClient, getClientTrafficsByEmail, getClientTrafficsById, getClientIps, clearClientIps
- Traffic management (4 methods): resetClientTraffic, resetAllTraffics, resetAllClientTraffics, deleteDepletedClients
- System operations (2 methods): getOnlineClients, createBackup
- Comprehensive error handling and automatic re-authentication
- TypeScript definitions for better developer experience
- ESM module support alongside CommonJS
- Complete documentation and wiki guides
- Interactive testing suite with 19 test files
- Security best practices implementation

### Features
- 🔐 Secure session-based authentication
- 🔄 Automatic login retry on session expiry
- 📊 Complete API coverage (19 routes tested and working)
- 🛡️ Server-side only design for security
- 📚 Comprehensive documentation with real-world examples
- 🧪 Extensive testing suite with actual API responses
- 📝 TypeScript support for better DX
- 🔗 Both CommonJS and ESM module support

### Security
- No vulnerabilities in dependencies
- Secure session cookie handling
- Server-side only architecture
- Input validation and error handling
- Automatic timeout and retry mechanisms

## [Unreleased]

### Planned
- Automated semantic releases
- Enhanced unit test coverage
- Performance benchmarking tools
- Advanced monitoring and analytics