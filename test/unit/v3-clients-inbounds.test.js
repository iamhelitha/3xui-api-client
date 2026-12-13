/**
 * Client and inbound routes (3x-ui v3): each method calls the right route with the right encoding.
 */

const ThreeXUI = require('../../index.js');

function send(name, args) {
    const client = new ThreeXUI('http://localhost:2053', { token: 'test-token' });
    client.api.request = jest.fn(async () => ({ data: { success: true } }));
    return client[name](...args).then((result) => ({ result, request: client.api.request.mock.calls[0][0] }));
}

/** A form body as an object; repeated fields become arrays. */
function decode(request) {
    if (request.headers['Content-Type'] !== 'application/x-www-form-urlencoded') {
        return request.data;
    }
    const params = new URLSearchParams(request.data);
    return Object.fromEntries([...new Set(params.keys())].map((key) =>
        [key, params.getAll(key).length > 1 ? params.getAll(key) : params.get(key)]));
}

test.each([
    ["getInboundTrafficSnapshot", [7], "GET", "/panel/api/inbounds/trafficSnapshot?revision=7", null],
    ["getInboundsSlim", [], "GET", "/panel/api/inbounds/list/slim", null],
    ["getInboundOptions", [], "GET", "/panel/api/inbounds/options", null],
    ["getAmneziaWgKernelReadiness", [], "GET", "/panel/api/inbounds/amneziawgKernelReadiness", null],
    ["getAllInboundLinks", [], "GET", "/panel/api/inbounds/allLinks", null],
    ["bulkDeleteInbounds", [[1, 2]], "POST", "/panel/api/inbounds/bulkDel", {"ids": [1, 2]}],
    ["setInboundEnable", ["X", false], "POST", "/panel/api/inbounds/setEnable/X", {"enable": false}],
    ["setInboundSubSortIndex", ["X", 2], "POST", "/panel/api/inbounds/X/subSortIndex", {"subSortIndex": 2}],
    ["resetInboundTraffic", ["X"], "POST", "/panel/api/inbounds/X/resetTraffic", null],
    ["deleteAllInboundClients", ["X"], "POST", "/panel/api/inbounds/X/delAllClients", null],
    ["pushClientTraffics", [{"masterGuid": "g", "traffics": []}], "POST", "/panel/api/inbounds/pushClientTraffics", {"masterGuid": "g", "traffics": []}],
    ["getInboundFallbacks", ["X"], "GET", "/panel/api/inbounds/X/fallbacks", null],
    ["setInboundFallbacks", ["X", []], "POST", "/panel/api/inbounds/X/fallbacks", {"fallbacks": []}],
    ["getAttachCandidates", [{"search": "a b"}], "GET", "/panel/api/clients/attachCandidates?search=a+b", null],
    ["getClientByQuery", ["a/b"], "GET", "/panel/api/clients/get?email=a%2Fb", null],
    ["getClientsBySubId", ["X"], "GET", "/panel/api/clients/get/subId/X", null],
    ["getClientsByTgId", ["X"], "GET", "/panel/api/clients/get/tgId/X", null],
    ["previewClientRenewal", [{"expiryTime": 0}], "POST", "/panel/api/clients/renewalPreview", {"expiryTime": 0}],
    ["updateModernClientByQuery", ["a/b", {"enable": false}], "POST", "/panel/api/clients/update?email=a%2Fb", {"enable": false}],
    ["deleteModernClientByQuery", ["a/b", {"keepTraffic": true}], "POST", "/panel/api/clients/del?email=a%2Fb&keepTraffic=1", null],
    ["setClientExternalLinks", ["X", []], "POST", "/panel/api/clients/X/externalLinks", {"externalLinks": []}],
    ["getWireguardDevices", ["a"], "GET", "/panel/api/clients/wireguardDevices?email=a", null],
    ["addWireguardDevice", ["a", {"name": "phone"}], "POST", "/panel/api/clients/wireguardDevices?email=a", {"name": "phone"}],
    ["setWireguardDeviceLimit", ["a", 3], "PUT", "/panel/api/clients/wireguardDevices/limit?email=a", {"limit": 3}],
    ["updateWireguardDevice", ["a", "X", {"enable": true}], "PATCH", "/panel/api/clients/wireguardDevices/X?email=a", {"enable": true}],
    ["deleteWireguardDevice", ["a", "X"], "DELETE", "/panel/api/clients/wireguardDevices/X?email=a", null],
    ["deleteOrphanClients", [], "POST", "/panel/api/clients/delOrphans", null],
    ["exportClients", [], "GET", "/panel/api/clients/export", null],
    ["importClients", [[{"inboundIds": [1]}]], "POST", "/panel/api/clients/import", {"data": "[{\"inboundIds\":[1]}]"}],
    ["bulkEnableModernClients", [["a"]], "POST", "/panel/api/clients/bulkEnable", {"emails": ["a"]}],
    ["bulkDisableModernClients", [["a"]], "POST", "/panel/api/clients/bulkDisable", {"emails": ["a"]}],
    ["getBulkAttachStatus", ["X"], "GET", "/panel/api/clients/bulkAttach/X", null],
    ["setGroupHosts", ["X", ["h"]], "POST", "/panel/api/clients/groups/X/hosts", {"hostGroupIds": ["h"]}],
    ["resetGroupTraffic", ["g"], "POST", "/panel/api/clients/groups/resetTraffic", {"name": "g"}],
    ["getClientHwids", ["X"], "POST", "/panel/api/clients/hwids/X", null],
    ["clearClientHwids", ["X"], "DELETE", "/panel/api/clients/hwids/X", null],
    ["deleteClientHwid", ["X", "X"], "DELETE", "/panel/api/clients/hwids/X/X", null],
    ["setClientHwidBlocked", ["X", "X", true], "POST", "/panel/api/clients/hwids/X/X/block", {"blocked": true}],
    ["getOnlinesByGuid", [], "POST", "/panel/api/clients/onlinesByGuid", null],
    ["getClientIpsByGuid", [], "POST", "/panel/api/clients/clientIpsByGuid", null],
    ["getActiveInbounds", [], "POST", "/panel/api/clients/activeInbounds", null],
    ["getClientUsageHistory", ["X"], "GET", "/panel/api/clients/usageHistory/X", null],
    ["generateHappLink", ["X"], "POST", "/panel/api/clients/happLink/X", null]
])('%s', async (name, args, method, url, body) => {
    const { request } = await send(name, args);
    expect([request.method.toUpperCase(), request.url]).toEqual([method, url]);
    if (body !== null) {
        expect(decode(request)).toEqual(body);
    }
});
