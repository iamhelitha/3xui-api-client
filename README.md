<p align="center">
  <img src="assets/banner.png" alt="3xui-api-client — the complete 3x-ui API client for Node.js" width="100%" />
</p>

# 3xui-api-client

A Node.js / TypeScript API client for the **3x-ui panel** (Xray-core), with easy-to-use methods for managing inbounds and clients across **VLESS, VMess, Trojan, Shadowsocks, WireGuard,** and **Reality** protocols.

[![npm version](https://badge.fury.io/js/3xui-api-client.svg)](https://badge.fury.io/js/3xui-api-client)
[![npm downloads](https://img.shields.io/npm/dm/3xui-api-client.svg)](https://www.npmjs.com/package/3xui-api-client)
[![GitHub stars](https://img.shields.io/github/stars/iamhelitha/3xui-api-client.svg)](https://github.com/iamhelitha/3xui-api-client)
[![Node.js Version](https://img.shields.io/node/v/3xui-api-client.svg)](https://nodejs.org/)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![Maintenance](https://img.shields.io/badge/Maintained%3F-yes-green.svg)](https://github.com/iamhelitha/3xui-api-client/graphs/commit-activity)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)

## 🚀 Context7 MCP Integration

This library is available through **[Context7 MCP](https://context7.com/iamhelitha/3xui-api-client)** for enhanced development experience with intelligent documentation integration. Use the package name `3xui-api-client` to get AI-powered context and documentation.

---

## Table of Contents

- [Features](#features)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [API Methods](#api-methods)
- [Documentation](#documentation)
- [Requirements](#requirements)
- [Contributing](#contributing)
- [Testing](#testing)
- [FAQ](#faq)
- [License](#license)

## Features

- ✅ **Dual Panel Support** - Works with both modern (React, v3.x+) and legacy (Vue, v2.x) 3x-ui panels
- ✅ **Auto-Detection** - Automatically detects panel version and uses correct endpoints
- ✅ **API Token Authentication** - Support for API token auth (3x-ui v3.0.2+) and cookie-based login
- ✅ **Automatic Credential Generation** - Built-in UUID, password, and key pair generators
- ✅ **Session Management** - Automatic login, session caching, and expiry handling
- ✅ **Security** - Input validation, secure headers, rate limiting, and error sanitization
- ✅ **Modern API Support** - Complete modern API (v3.x+) with advanced client management
- ✅ **Legacy API Support** - Full backward compatibility with legacy API methods
- ✅ **TypeScript Definitions** - Complete type definitions for IDE support
- ✅ **124 API Methods** - Comprehensive coverage of all 3x-ui panel operations

## Installation

```bash
npm install 3xui-api-client
```

## Quick Start

### Cookie-Based Authentication

```javascript
const ThreeXUI = require('3xui-api-client');

const client = new ThreeXUI('https://your-3xui-server.com', 'username', 'password');

// Get all inbounds
const inbounds = await client.getInbounds();
console.log(inbounds);
```

### API Token Authentication (v3.0.2+)

```javascript
const client = new ThreeXUI('https://your-3xui-server.com', {
  token: 'your-api-token'
});

const inbounds = await client.getInbounds();
```

### Panel Version Support

This library **automatically supports both modern and legacy 3x-ui panels**:

```javascript
// Automatic detection (recommended)
// Works with both modern and legacy panels
const client = new ThreeXUI('https://your-3xui-server.com', 'username', 'password');
await client.login();
// Automatically detects panel version and uses correct endpoints

// Explicit version (optional, for performance)
const client = new ThreeXUI('https://your-3xui-server.com', 'username', 'password', {
  panelType: 'modern'  // or 'legacy' or 'auto' (default)
});
```

**Supported Panel Types:**
- ✅ **Modern Panels** - React-based, v3.x+ with `/panel/api/*` endpoints
- ✅ **Legacy Panels** - Vue-based, v2.x with `/login` endpoint
- ✅ **Auto-Detection** - Tries modern first, falls back to legacy if needed
- ✅ **Session Caching** - Detected version is cached for faster subsequent logins

## API Methods

### Client Management (Modern API - v3.x+)

#### Read Operations
- `getClients()` - Get all clients
- `getPagedClients(params)` - Get paginated client list
- `getClient(email)` - Get specific client by email
- `getClientTraffic(email)` - Get client traffic statistics
- `getSubLinks(subId)` - Get subscription links by subscription ID
- `getClientLinks(email)` - Get generic client links
- `getGroups()` - Get all client groups
- `getGroupEmails(groupName)` - Get emails in specific group
- `getOnlines()` - Get currently online clients
- `getModernLastOnline()` - Get last online status
- `getModernClientIps(email)` - Get client IP list

#### Write Operations
- `addModernClient(data)` - Add new client (modern API)
- `updateModernClient(email, data)` - Update client details
- `deleteModernClient(email)` - Delete client
- `attachClientToInbounds(email, data)` - Attach client to inbounds
- `detachClientFromInbounds(email, data)` - Detach client from inbounds
- `resetModernClientTrafficByEmail(email)` - Reset client traffic
- `updateModernClientTrafficByEmail(email, data)` - Update traffic limits
- `clearModernClientIps(email)` - Clear client IP restrictions

#### Bulk Operations
- `bulkCreateModernClients(data)` - Bulk create clients
- `bulkDeleteModernClients(data)` - Bulk delete clients
- `bulkAttachModernClients(data)` - Bulk attach to inbounds
- `bulkDetachModernClients(data)` - Bulk detach from inbounds
- `bulkAdjustModernClients(data)` - Bulk adjust settings
- `bulkResetTrafficModernClients(data)` - Bulk reset traffic
- `resetAllModernClientTraffics()` - Reset all client traffic
- `deleteDepletedModernClients()` - Delete depleted clients

#### Group Management
- `createGroup(data)` - Create client group
- `renameGroup(data)` - Rename existing group
- `deleteGroup(data)` - Delete group
- `bulkAddGroups(data)` - Bulk add groups
- `bulkRemoveGroups(data)` - Bulk remove groups

### Client Management (Legacy API)

On 3x-ui v3, `getClientIps`, `clearClientIps`, `resetClientTraffic`,
`getLastOnline`, `getOnlineClients` and `createBackup` use the v3 routes, and
`getClientTrafficsByEmail` does too. v3 has no route for `addClient`,
`updateClient`, `deleteClient`, `deleteClientByEmail`, `updateClientTraffic`,
`getClientTrafficsById`, `resetAllClientTraffics` or `deleteDepletedClients`:
those work on v2 panels only, so use the modern methods above on v3.

- `addClient(clientConfig)` - Add client
- `updateClient(clientId, clientConfig)` - Update client
- `deleteClient(inboundId, clientId)` - Delete client
- `deleteClientByEmail(inboundId, email)` - Delete by email
- `getClientTrafficsByEmail(email)` - Get traffic by email
- `getClientTrafficsById(id)` - Get traffic by ID
- `getClientIps(email)` - Get client IPs
- `clearClientIps(email)` - Clear IP restrictions
- `updateClientTraffic(email, trafficConfig)` - Update traffic limits
- `resetClientTraffic(inboundId, email)` - Reset traffic
- `resetAllTraffics()` - Reset all traffic globally
- `resetAllClientTraffics(inboundId)` - Reset inbound traffic
- `deleteDepletedClients(inboundId)` - Delete depleted clients

### Inbound Management

- `getInbounds()` - Get all inbounds
- `getInbound(id)` - Get specific inbound
- `addInbound(inboundConfig)` - Add new inbound
- `updateInbound(id, inboundConfig)` - Update inbound
- `deleteInbound(id)` - Delete inbound
- `importInbounds(inbounds)` - Bulk import inbounds
- `getLastOnline()` - Get last online info

### Node Management

- `getNodes()` - Get all nodes
- `getNode(id)` - Get specific node
- `getNodeHistory(id, metric, bucket)` - Get node metrics history
- `addNode(data)` - Add new node
- `updateNode(id, data)` - Update node
- `deleteNode(id)` - Delete node
- `setNodeEnable(id)` - Enable node
- `testNode(data)` - Test node connectivity
- `probeNode(id)` - Probe node status

### Custom Geo Management

3x-ui v3 removed custom geo files, so these work on older panels only.

- `getCustomGeos()` - Get custom geo sites/IPs
- `getGeoAliases()` - Get geo aliases
- `addCustomGeo(data)` - Add custom geo
- `updateCustomGeo(id, data)` - Update geo
- `deleteCustomGeo(id)` - Delete geo
- `downloadCustomGeo(id)` - Download geo data
- `updateAllCustomGeo()` - Update all geo data

### Client and inbound routes (3x-ui v3)

- `getInboundTrafficSnapshot(revision)` - Traffic counters of all inbounds, optionally since a revision
- `getInboundsSlim()` - Inbounds without client details
- `getInboundOptions()` - Inbound choices for pickers
- `getAmneziaWgKernelReadiness()` - Whether the host can run AmneziaWG in the kernel
- `getAllInboundLinks()` - Share links of every client
- `bulkDeleteInbounds(ids)` - Delete several inbounds
- `setInboundEnable(id, enable)` - Enable or disable an inbound
- `setInboundSubSortIndex(id, subSortIndex)` - Set an inbound's position in subscriptions
- `resetInboundTraffic(id)` - Zero an inbound's traffic counters
- `deleteAllInboundClients(id)` - Delete every client of an inbound
- `pushClientTraffics(data)` - Accept traffic totals from a master panel (node sync)
- `getInboundFallbacks(id)` - Fallback rules of an inbound
- `setInboundFallbacks(id, fallbacks)` - Replace an inbound's fallback rules
- `getAttachCandidates(params = {})` - Clients that can be attached to inbounds; needs sourceId or inboundIds (also search, group, page)
- `getClientByQuery(email)` - One client, for emails that do not fit in a path
- `getClientsBySubId(subId)` - Clients with a subscription ID
- `getClientsByTgId(tgId)` - Clients with a Telegram ID
- `previewClientRenewal(data)` - When a renewal schedule would next apply
- `updateModernClientByQuery(email, data, options = {})` - Update a client whose email does not fit in a path
- `deleteModernClientByQuery(email, options = {})` - Delete a client whose email does not fit in a path
- `setClientExternalLinks(email, externalLinks)` - Replace a client's external links and subscriptions
- `getWireguardDevices(email)` - A client's WireGuard devices
- `addWireguardDevice(email, data)` - Add a WireGuard device
- `setWireguardDeviceLimit(email, limit)` - Set how many WireGuard devices a client may have
- `updateWireguardDevice(email, deviceId, data)` - Rename or enable a WireGuard device
- `deleteWireguardDevice(email, deviceId)` - Delete a WireGuard device
- `deleteOrphanClients()` - Delete clients attached to no inbound
- `exportClients()` - Every client with credentials, in the form importClients takes
- `importClients(items)` - Create clients from an exportClients result
- `bulkEnableModernClients(emails)` - Enable several clients
- `bulkDisableModernClients(emails)` - Disable several clients
- `getBulkAttachStatus(id)` - Progress of a background bulk attach
- `setGroupHosts(name, hostGroupIds)` - Limit a client group to host groups
- `resetGroupTraffic(name)` - Zero the traffic of a group
- `getClientHwids(email)` - A client's registered devices
- `clearClientHwids(email)` - Forget all unblocked devices
- `deleteClientHwid(email, hwidId)` - Remove one unblocked device
- `setClientHwidBlocked(email, hwidId, blocked)` - Block or unblock a device
- `getOnlinesByGuid()` - Online clients per node
- `getClientIpsByGuid()` - Client IPs per node
- `getActiveInbounds()` - Inbounds with active clients, per node
- `getClientUsageHistory(email)` - A client's usage history
- `generateHappLink(clientId)` - Happ subscription link for a client (by numeric ID)

### Hosts, nodes, settings and API tokens (3x-ui v3)

Host group and node updates replace the whole object, so send every field.

- `getHosts()` - Host groups of all inbounds
- `getHostsRaw()` - Every host row with its numeric ID
- `getHostGroup(groupId)` - One host group
- `getInboundHosts(inboundId)` - Host groups of an inbound
- `getHostTags()` - Tags used by hosts
- `addHostGroup(data)` - Add a host group
- `updateHostGroup(groupId, data)` - Replace a host group
- `deleteHostGroup(groupId)` - Delete a host group
- `setHostGroupEnable(groupId, enable)` - Enable or disable a host group
- `reorderHostGroups(ids)` - Set the order of host groups
- `bulkAddHostGroups(data)` - Add a host group to several inbounds
- `bulkSetHostGroupsEnable(ids, enable)` - Enable or disable several host groups
- `bulkDeleteHostGroups(ids)` - Delete several host groups
- `getNodeMtlsCa()` - This panel's mTLS certificate authority
- `trustNodeMtlsCa(caCert)` - Trust a master panel's certificate authority
- `reloadNodeMtlsClient()` - Reload the mTLS client certificate
- `getNodeWebCert(id)` - Web certificate paths on a node
- `getNodeCertFingerprint(data)` - Certificate fingerprint of a node
- `getRemoteNodeInbounds(data)` - Inbounds of a node from its connection details
- `restartNodeXray(id)` - Restart Xray on a node
- `restartNodePanel(id)` - Restart a node's panel
- `updateNodePanels(ids, dev = false)` - Update the panel on several nodes
- `getFactoryDefaultSettings()` - Shipped default settings
- `validateRegex(regex)` - Check a regular expression the way the panel reads it
- `testSmtp()` - Test the saved SMTP settings
- `testTelegramBot()` - Send a test Telegram message
- `getTelegramBotCapabilities()` - What the configured bot can do
- `testDiscordBot()` - Send a test Discord message
- `testWechat()` - Send a test WeChat notification
- `getApiTokens()` - API tokens, without their values
- `createApiToken(data)` - Create an API token; its value is returned only once
- `deleteApiToken(id, expectedScope)` - Delete an API token
- `setApiTokenEnabled(id, enabled, expectedScope)` - Enable or disable an API token

### Xray, balancers and server routes (3x-ui v3)

Outbound subscription and subscription balancer updates replace the whole
object, so send every field.

- `getXrayDefaultJsonConfig()` - The shipped Xray config template
- `manageNord(action, data = {})` - NordVPN outbound actions (countries, servers, reg, data, del)
- `managePia(action, data = {})` - Private Internet Access outbound actions
- `testOutbounds(outbounds, options = {})` - Probe several outbounds at once
- `getBalancerStatus(tags)` - Live state of routing balancers
- `setBalancerOverride(tag, target)` - Force a balancer to one outbound; an empty target clears it
- `testRoute(connection)` - Which outbound the router would pick
- `getGeodataFiles()` - Geo databases on the panel host
- `getGeodataCategories(params)` - Categories in a geo database
- `getGeodataEntries(params)` - Rules in a geo category
- `validateGeodata(tokens, kind)` - Routing tokens that do not resolve
- `getOutboundSubscriptions()` - Subscriptions that supply outbounds
- `addOutboundSubscription(data)` - Add an outbound subscription
- `updateOutboundSubscription(id, data)` - Replace an outbound subscription
- `deleteOutboundSubscription(id)` - Delete an outbound subscription
- `refreshOutboundSubscription(id)` - Fetch a subscription again
- `moveOutboundSubscription(id, direction)` - Change a subscription's priority
- `parseOutboundSubscription(data)` - Preview a subscription URL without saving
- `getSubBalancers()` - Balancers added to client subscriptions
- `addSubBalancer(data)` - Add a subscription balancer
- `updateSubBalancer(id, data)` - Replace a subscription balancer
- `deleteSubBalancer(id)` - Delete a subscription balancer
- `getRealityWatches()` - Watched REALITY inbounds
- `getRealityWatch(inboundId)` - Watch state of one inbound
- `saveRealityWatch(inboundId, data)` - Set spare targets and automatic replacement
- `switchRealityTarget(inboundId, target)` - Move an inbound to another target
- `testRealityTarget(target)` - Check a REALITY target with a real connection
- `getOpenApiSpec()` - The panel's OpenAPI description
- `getFail2banStatus()` - Fail2ban state
- `getNetworkInterfaces()` - Network interfaces of the host
- `getMetricHistory(metric, bucket)` - History of a host metric
- `getOverviewHistory(bucket)` - History of the overview metrics
- `getXrayMetricsState()` - Whether Xray metrics are available
- `getXrayMetricsHistory(metric, bucket)` - History of an Xray metric
- `getXrayObservatory()` - Outbound health from the Xray observatory
- `getXrayObservatoryHistory(tag, bucket)` - Health history of one outbound
- `getPanelUpdateInfo()` - Whether a newer panel release exists
- `getPanelUpdateStatus()` - How the last panel update went
- `getMigrationFile()` - Download the database in the other database format
- `getNodeDescendants()` - Nodes below this panel
- `updatePanel(dev = false)` - Update and restart the panel
- `setUpdateChannel(dev)` - Choose stable or dev panel updates
- `getAmneziaWgLogs(count, filter)` - AmneziaWG log lines
- `getCertHash(source)` - SHA-256 of a certificate file or content
- `getRemoteCertHash(server, allowPrivate)` - SHA-256 of a live server's certificate
- `scanRealityTarget(data)` - Probe one REALITY target
- `scanRealityTargets(targets)` - Probe and rank REALITY targets
- `getServerClientIps()` - All recorded client IPs (node sync)
- `mergeServerClientIps(ips)` - Merge client IPs from another panel (node sync)

### Server Management

- `getServerStatus()` - Get CPU, RAM, uptime
- `getCPUHistory(bucket)` - Get CPU usage history
- `getXrayVersion()` - Get Xray version
- `getConfigJson()` - Get Xray config JSON
- `getDb()` - Download database
- `stopXrayService()` - Stop Xray core
- `restartXrayService()` - Restart Xray core
- `installXray(version)` - Install specific Xray version
- `getPanelLogs(count)` - Get panel logs
- `getXrayLogs(count)` - Get Xray logs
- `updateGeofile(fileName)` - Update GeoIP/GeoSite files
- `importDB(formData)` - Import database

### Panel Settings

- `getAllSettings()` - Get all panel settings
- `updateSetting(settings)` - Update settings
- `updateUser(oldUsername, oldPassword, newUsername, newPassword)` - Change admin credentials
- `restartPanel()` - Restart panel
- `getDefaultSettings()` - Get default settings
- `getDefaultJsonConfig()` - Get default Xray JSON config

### Xray Configuration

- `getXrayConfig()` - Get Xray configuration
- `updateXrayConfig(config)` - Update Xray configuration
- `manageWarp(action, data)` - Manage WARP settings
- `testOutbound(outbound, options)` - Test connectivity through an outbound configuration
- `getOutboundsTraffic()` - Get outbound traffic statistics
- `resetOutboundsTraffic()` - Reset outbound traffic
- `getXrayResult()` - Get Xray execution result

### Server-Side Generators

- `getNewUUID()` - Generate UUID server-side
- `getNewX25519Cert()` - Generate X25519 certificate
- `getNewmldsa65()` - Generate MLDSA65 key
- `getNewmlkem768()` - Generate ML-KEM-768 key
- `getNewVlessEnc()` - Generate VLESS encryption
- `getNewEchCert()` - Generate ECH certificate

### Credential Generation

- `generateCredentials(protocol, options)` - Generate protocol-specific credentials
- `generateUUID(secure)` - Generate UUID
- `generatePassword(length, options)` - Generate password
- `generateBulkCredentials(protocol, count, options)` - Bulk generate credentials
- `generateWireGuardKeys()` - Generate WireGuard key pair
- `generateRealityKeys()` - Generate Reality key pair
- `generatePort(min, max)` - Generate random port
- `getShadowsocksCiphers()` - List SS cipher methods
- `getRecommendedShadowsocksCipher()` - Get recommended cipher
- `validateCredentials(credentials, protocol)` - Validate credentials

### Enhanced Client Management

- `addClientWithCredentials(inboundId, protocol, options)` - Add client with auto-generated credentials
- `updateClientWithCredentials(clientId, inboundId, options)` - Update client with credential management. Set expiry with `expiryTime` (Unix ms) or `expiryDays` (from now), not both; `0` means never

### Session Management

- `login(forceRefresh)` - Authenticate with credentials/token
- `logout()` - Clear session
- `isSessionValid()` - Check session validity
- `getSessionStats()` - Get session statistics
- `clearAllSessions()` - Clear all cached sessions
- `getTwoFactorEnable()` - Check 2FA status

### System

- `getOnlineClients()` - Get online clients
- `createBackup()` - Create system backup
- `backupToTgBot()` - Send backup to Telegram
- `getSecurityStats()` - Get security monitoring data

## Documentation

For comprehensive guides, examples, and implementation patterns, visit our **[Wiki](https://github.com/iamhelitha/3xui-api-client/wiki)**:

- 📚 [Use Cases & Examples](https://github.com/iamhelitha/3xui-api-client/wiki/Use-Cases)
- 🔐 [Authentication Guide](https://github.com/iamhelitha/3xui-api-client/wiki/Authentication-Guide)
- 🌐 [Inbound Management](https://github.com/iamhelitha/3xui-api-client/wiki/Inbound-Management)
- 👥 [Client Management](https://github.com/iamhelitha/3xui-api-client/wiki/Client-Management)
- 📊 [Traffic Management](https://github.com/iamhelitha/3xui-api-client/wiki/Traffic-Management)
- ⚙️ [System Operations](https://github.com/iamhelitha/3xui-api-client/wiki/System-Operations)
- 🌐 [Modern API Guide](https://github.com/iamhelitha/3xui-api-client/wiki/Modern-API)

## Requirements

- Node.js >= 18.0.0
- 3x-ui panel v2.0+ (or v3.0.2+ for API token authentication)
- API access enabled on your 3x-ui server

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'feat: add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## Testing

```bash
npm test        # unit tests, no panel needed
npm run lint
```

The numbered scripts in `test/` need a live panel and are not part of `npm test`.

## Releasing

1. Set `version` with `npm version <x.y.z> --no-git-tag-version` and move the
   `[Unreleased]` changelog entries under it.
2. Merge to `main`, then publish a GitHub release tagged `vx.y.z`.
3. [`release.yml`](.github/workflows/release.yml) lints, tests, checks that the
   tag matches `package.json` and publishes to npm.

Publishing uses npm's
[Trusted Publishing](https://docs.npmjs.com/trusted-publishers), so no npm token
is stored. The package settings on npmjs.com must name this repository and the
workflow file `release.yml`, with `npm publish` allowed.

## FAQ

**Q: Do I need to call `login()` explicitly?**
A: No, the client automatically logs in before the first API call. Just create the client and start using it.

**Q: Can I use API tokens instead of username/password?**
A: Yes, use `{ token: 'your-api-token' }` instead of username/password (requires 3x-ui v3.0.2+).

**Q: How do I store session cookies securely?**
A: See the [Session Security](#session-security) section below and the [Authentication Guide](https://github.com/iamhelitha/3xui-api-client/wiki/Authentication-Guide) for server-side storage patterns.

**Q: Which authentication method is more secure?**
A: API tokens are recommended for production. See [Authentication Guide](https://github.com/iamhelitha/3xui-api-client/wiki/Authentication-Guide) for comparison.

**Q: Can I use the client in browsers?**
A: No, this is a Node.js library. Use it on your server side with proper CORS/security headers.

**Q: How do I migrate from v2.x to v3.x?**
A: The library is backward compatible. See [CHANGELOG.md](CHANGELOG.md) for breaking changes (if any).

**Q: Can I bulk operations with this client?**
A: Yes, use the `bulk*` methods for efficient batch operations. See [Client Management](https://github.com/iamhelitha/3xui-api-client/wiki/Client-Management) for examples.

## Session Security

> [!IMPORTANT]
> The 3x-ui session cookie grants **full admin access** to your panel. Treat it with the same care as a password or API secret.

### Cookie storage is unencrypted by default

Both built-in session stores save the cookie in plaintext:

| Store | Where the cookie lives |
|---|---|
| `MemorySessionStore` (default) | Plain JS `Map` in process heap |
| `DatabaseSessionStore` | `session_data TEXT` column, no encryption |
| `RedisSessionStore` | Plain string value in Redis |

**Recommendations:**
- **Memory store** — safe for single-process, single-instance deployments. In shared/multi-tenant environments a heap dump exposes live admin cookies. Prefer Redis or DB stores with proper access controls.
- **Database store** — restrict the DB user to only the sessions table with the minimum required privileges, and enable encryption-at-rest on the database itself.
- **Redis store** — use Redis ACLs to restrict key-space access and enable TLS for the Redis connection.
- For the highest security, use **API tokens** (`{ token: 'your-api-token' }`) instead of username/password — tokens can be scoped and revoked without a session cookie.

### Session key is deterministic

The cache key is `sha256(baseURL:username)`. It is an intentionally stable lookup key, not a secret. Anyone with read access to the session store can correlate rows to specific panels and users. Protect the **values** (cookies), not the keys.

### Serverless and multi-instance deployments

Each serverless cold start (e.g. Vercel, AWS Lambda) creates a fresh in-memory session, triggering a `/login` call per instance. A few things to keep in mind:

1. **Use a shared external store** (`RedisSessionStore` or `DatabaseSessionStore`) so instances can reuse existing sessions instead of re-authenticating every time.
2. **Re-login backoff** — the client applies a configurable delay (default **500 ms**) before each forced re-login on a `401` response. This prevents a burst of cold starts from simultaneously hammering the panel login endpoint and tripping rate-limiting or fail2ban rules. You can tune it:

```js
const client = new XuiApiClient({
  baseURL: 'https://your-panel.example.com',
  username: 'admin',
  password: 'secret',
  maxLoginRetries: 3,      // max 401-triggered re-login attempts (default: 3)
  loginRetryBackoff: 1000, // ms to wait before each retry (default: 500, set 0 to disable)
});
```

3. **Rate limit awareness** — `maxLoginRetries` is per-instance. Across many concurrent instances you can still exceed the panel's login-attempt limit. If your panel has fail2ban enabled, ensure your egress IP is whitelisted or use API token auth to avoid the login flow entirely.

## License

This project is licensed under the Apache License 2.0 - see the [LICENSE](LICENSE) file for details.

## Support

- 📖 [Wiki & Documentation](https://github.com/iamhelitha/3xui-api-client/wiki)
- 🐛 [Report Issues](https://github.com/iamhelitha/3xui-api-client/issues)
- 💬 [Discussions](https://github.com/iamhelitha/3xui-api-client/discussions)

## Author

**Helitha Guruge** - [@iamhelitha](https://github.com/iamhelitha)

---

⚠️ **Security Notice**: Always store credentials and session cookies securely. Never expose them in client-side code or commit them to version control.

