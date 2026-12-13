# 3x-ui v3 API Reference

The 125 methods added in 3.3.0 for 3x-ui v3 panels, checked against 3x-ui 3.12.0. Each
returns the panel's `{ success, msg, obj }` envelope unless noted. A refusal from
the panel arrives as `success: false`, not as a thrown error, so check it.

For the client, group and node methods that existed before, see the
[Modern API Guide](Modern-API.md).

- [Inbounds](#inbounds)
- [Clients](#clients)
- [Devices and groups](#devices-and-groups)
- [Host groups](#host-groups)
- [Nodes](#nodes)
- [Settings and API tokens](#settings-and-api-tokens)
- [Xray, routing and geo data](#xray-routing-and-geo-data)
- [Outbound subscriptions and subscription balancers](#outbound-subscriptions-and-subscription-balancers)
- [REALITY watch and targets](#reality-watch-and-targets)
- [Server](#server)

## Inbounds

| Method | What it does |
|--------|--------------|
| `getInboundTrafficSnapshot(revision)` | Traffic counters of all inbounds, optionally since a revision |
| `getInboundsSlim()` | Inbounds without client details |
| `getInboundOptions()` | Inbound choices for pickers |
| `getAmneziaWgKernelReadiness()` | Whether the host can run AmneziaWG in the kernel |
| `getAllInboundLinks()` | Share links of every client |
| `bulkDeleteInbounds(ids)` | Delete several inbounds |
| `setInboundEnable(id, enable)` | Enable or disable an inbound |
| `setInboundSubSortIndex(id, subSortIndex)` | Set an inbound's position in subscriptions |
| `resetInboundTraffic(id)` | Zero an inbound's traffic counters |
| `deleteAllInboundClients(id)` | Delete every client of an inbound |
| `pushClientTraffics(data)` | Accept traffic totals from a master panel (node sync) |
| `getInboundFallbacks(id)` | Fallback rules of an inbound |
| `setInboundFallbacks(id, fallbacks)` | Replace an inbound's fallback rules |

## Clients

`exportClients()` returns every client's credentials. Treat the result as a secret.

```javascript
const { obj } = await client.exportClients();
// later, on this or another panel
await client.importClients(obj);
```

| Method | What it does |
|--------|--------------|
| `getAttachCandidates(params = {})` | Clients that can be attached to inbounds (sourceId, inboundIds, search, group, page) |
| `getClientByQuery(email)` | One client, for emails that do not fit in a path |
| `getClientsBySubId(subId)` | Clients with a subscription ID |
| `getClientsByTgId(tgId)` | Clients with a Telegram ID |
| `previewClientRenewal(data)` | When a renewal schedule would next apply |
| `updateModernClientByQuery(email, data, options = {})` | Update a client whose email does not fit in a path |
| `deleteModernClientByQuery(email, options = {})` | Delete a client whose email does not fit in a path |
| `setClientExternalLinks(email, externalLinks)` | Replace a client's external links and subscriptions |
| `deleteOrphanClients()` | Delete clients attached to no inbound |
| `exportClients()` | Every client with credentials, in the form importClients takes |
| `importClients(items)` | Create clients from an exportClients result |
| `bulkEnableModernClients(emails)` | Enable several clients |
| `bulkDisableModernClients(emails)` | Disable several clients |
| `getBulkAttachStatus(id)` | Progress of a background bulk attach |
| `getClientUsageHistory(email)` | A client's usage history |
| `generateHappLink(clientId)` | Happ subscription link for a client (by numeric ID) |

## Devices and groups

| Method | What it does |
|--------|--------------|
| `getWireguardDevices(email)` | A client's WireGuard devices |
| `addWireguardDevice(email, data)` | Add a WireGuard device |
| `setWireguardDeviceLimit(email, limit)` | Set how many WireGuard devices a client may have |
| `updateWireguardDevice(email, deviceId, data)` | Rename or enable a WireGuard device |
| `deleteWireguardDevice(email, deviceId)` | Delete a WireGuard device |
| `setGroupHosts(name, hostGroupIds)` | Limit a client group to host groups |
| `resetGroupTraffic(name)` | Zero the traffic of a group |
| `getClientHwids(email)` | A client's registered devices |
| `clearClientHwids(email)` | Forget all unblocked devices |
| `deleteClientHwid(email, hwidId)` | Remove one unblocked device |
| `setClientHwidBlocked(email, hwidId, blocked)` | Block or unblock a device |
| `getOnlinesByGuid()` | Online clients per node |
| `getClientIpsByGuid()` | Client IPs per node |
| `getActiveInbounds()` | Inbounds with active clients, per node |

## Host groups

`updateHostGroup` replaces the whole group, so read it first:

```javascript
const { obj } = await client.getHostGroup(groupId);
await client.updateHostGroup(groupId, { ...obj, remark: 'cdn-2' });
```

| Method | What it does |
|--------|--------------|
| `getHosts()` | Host groups of all inbounds |
| `getHostsRaw()` | Every host row with its numeric ID |
| `getHostGroup(groupId)` | One host group |
| `getInboundHosts(inboundId)` | Host groups of an inbound |
| `getHostTags()` | Tags used by hosts |
| `addHostGroup(data)` | Add a host group |
| `updateHostGroup(groupId, data)` | Replace a host group |
| `deleteHostGroup(groupId)` | Delete a host group |
| `setHostGroupEnable(groupId, enable)` | Enable or disable a host group |
| `reorderHostGroups(ids)` | Set the order of host groups |
| `bulkAddHostGroups(data)` | Add a host group to several inbounds |
| `bulkSetHostGroupsEnable(ids, enable)` | Enable or disable several host groups |
| `bulkDeleteHostGroups(ids)` | Delete several host groups |

## Nodes

These are in addition to the node methods in the [Modern API Guide](Modern-API.md#nodes).

| Method | What it does |
|--------|--------------|
| `getNodeMtlsCa()` | This panel's mTLS certificate authority |
| `trustNodeMtlsCa(caCert)` | Trust a master panel's certificate authority |
| `reloadNodeMtlsClient()` | Reload the mTLS client certificate |
| `getNodeWebCert(id)` | Web certificate paths on a node |
| `getNodeCertFingerprint(data)` | Certificate fingerprint of a node |
| `getRemoteNodeInbounds(data)` | Inbounds of a node from its connection details |
| `restartNodeXray(id)` | Restart Xray on a node |
| `restartNodePanel(id)` | Restart a node's panel |
| `updateNodePanels(ids, dev = false)` | Update the panel on several nodes |

## Settings and API tokens

Pass the token's current `scope` as `expectedScope` when deleting or disabling it.

| Method | What it does |
|--------|--------------|
| `getFactoryDefaultSettings()` | Shipped default settings |
| `validateRegex(regex)` | Check a regular expression the way the panel reads it |
| `testSmtp()` | Test the saved SMTP settings |
| `testTelegramBot()` | Send a test Telegram message |
| `getTelegramBotCapabilities()` | What the configured bot can do |
| `testDiscordBot()` | Send a test Discord message |
| `testWechat()` | Send a test WeChat notification |
| `getApiTokens()` | API tokens, without their values |
| `createApiToken(data)` | Create an API token; its value is returned only once |
| `deleteApiToken(id, expectedScope)` | Delete an API token |
| `setApiTokenEnabled(id, enabled, expectedScope)` | Enable or disable an API token |

## Xray, routing and geo data

```javascript
const route = await client.testRoute({ domain: 'example.com', port: 443, network: 'tcp' });
```

| Method | What it does |
|--------|--------------|
| `getXrayDefaultJsonConfig()` | The shipped Xray config template |
| `manageNord(action, data = {})` | NordVPN outbound actions (countries, servers, reg, data, del) |
| `managePia(action, data = {})` | Private Internet Access outbound actions |
| `testOutbounds(outbounds, options = {})` | Probe several outbounds at once |
| `getBalancerStatus(tags)` | Live state of routing balancers |
| `setBalancerOverride(tag, target)` | Force a balancer to one outbound; an empty target clears it |
| `testRoute(connection)` | Which outbound the router would pick |
| `getGeodataFiles()` | Geo databases on the panel host |
| `getGeodataCategories(params)` | Categories in a geo database |
| `getGeodataEntries(params)` | Rules in a geo category |
| `validateGeodata(tokens, kind)` | Routing tokens that do not resolve |

## Outbound subscriptions and subscription balancers

Both update methods replace the whole object. Fields you leave out return to their defaults, so send every field.

| Method | What it does |
|--------|--------------|
| `getOutboundSubscriptions()` | Subscriptions that supply outbounds |
| `addOutboundSubscription(data)` | Add an outbound subscription |
| `updateOutboundSubscription(id, data)` | Replace an outbound subscription |
| `deleteOutboundSubscription(id)` | Delete an outbound subscription |
| `refreshOutboundSubscription(id)` | Fetch a subscription again |
| `moveOutboundSubscription(id, direction)` | Change a subscription's priority |
| `parseOutboundSubscription(data)` | Preview a subscription URL without saving |
| `getSubBalancers()` | Balancers added to client subscriptions |
| `addSubBalancer(data)` | Add a subscription balancer |
| `updateSubBalancer(id, data)` | Replace a subscription balancer |
| `deleteSubBalancer(id)` | Delete a subscription balancer |

## REALITY watch and targets

| Method | What it does |
|--------|--------------|
| `getRealityWatches()` | Watched REALITY inbounds |
| `getRealityWatch(inboundId)` | Watch state of one inbound |
| `saveRealityWatch(inboundId, data)` | Set spare targets and automatic replacement |
| `switchRealityTarget(inboundId, target)` | Move an inbound to another target |
| `testRealityTarget(target)` | Check a REALITY target with a real connection |
| `scanRealityTarget(data)` | Probe one REALITY target |
| `scanRealityTargets(targets)` | Probe and rank REALITY targets |
| `getCertHash(source)` | SHA-256 of a certificate file or content |
| `getRemoteCertHash(server, allowPrivate)` | SHA-256 of a live server's certificate |

## Server

`getMigrationFile()` resolves to a `Buffer`, not the usual `{ success, msg, obj }`.

| Method | What it does |
|--------|--------------|
| `getOpenApiSpec()` | The panel's OpenAPI description |
| `getFail2banStatus()` | Fail2ban state |
| `getNetworkInterfaces()` | Network interfaces of the host |
| `getMetricHistory(metric, bucket)` | History of a host metric |
| `getOverviewHistory(bucket)` | History of the overview metrics |
| `getXrayMetricsState()` | Whether Xray metrics are available |
| `getXrayMetricsHistory(metric, bucket)` | History of an Xray metric |
| `getXrayObservatory()` | Outbound health from the Xray observatory |
| `getXrayObservatoryHistory(tag, bucket)` | Health history of one outbound |
| `getPanelUpdateInfo()` | Whether a newer panel release exists |
| `getPanelUpdateStatus()` | How the last panel update went |
| `getMigrationFile()` | Download the database in the other database format |
| `getNodeDescendants()` | Nodes below this panel |
| `updatePanel(dev = false)` | Update and restart the panel |
| `setUpdateChannel(dev)` | Choose stable or dev panel updates |
| `getAmneziaWgLogs(count, filter)` | AmneziaWG log lines |
| `getServerClientIps()` | All recorded client IPs (node sync) |
| `mergeServerClientIps(ips)` | Merge client IPs from another panel (node sync) |

---

## Navigation

- [Home](Home.md)
- [Modern API Guide](Modern-API.md)
- [System Operations](System-Operations.md)
