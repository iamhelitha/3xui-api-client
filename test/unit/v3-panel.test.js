/**
 * Hosts, nodes, settings and API tokens (3x-ui v3): each method calls the right route with the right encoding.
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
    ["getHosts", [], "GET", "/panel/api/hosts/list", null],
    ["getHostsRaw", [], "GET", "/panel/api/hosts/raw", null],
    ["getHostGroup", ["X"], "GET", "/panel/api/hosts/get/X", null],
    ["getInboundHosts", ["X"], "GET", "/panel/api/hosts/byInbound/X", null],
    ["getHostTags", [], "GET", "/panel/api/hosts/tags", null],
    ["addHostGroup", [{"remark": "r"}], "POST", "/panel/api/hosts/add", {"remark": "r"}],
    ["updateHostGroup", ["X", {"remark": "r"}], "POST", "/panel/api/hosts/update/X", {"remark": "r"}],
    ["deleteHostGroup", ["X"], "POST", "/panel/api/hosts/del/X", null],
    ["setHostGroupEnable", ["X", true], "POST", "/panel/api/hosts/setEnable/X", {"enable": true}],
    ["reorderHostGroups", [["a"]], "POST", "/panel/api/hosts/reorder", {"ids": ["a"]}],
    ["bulkAddHostGroups", [{"inboundIds": [1]}], "POST", "/panel/api/hosts/bulk/add", {"inboundIds": [1]}],
    ["bulkSetHostGroupsEnable", [["a"], false], "POST", "/panel/api/hosts/bulk/setEnable", {"ids": ["a"], "enable": false}],
    ["bulkDeleteHostGroups", [["a"]], "POST", "/panel/api/hosts/bulk/del", {"ids": ["a"]}],
    ["getNodeMtlsCa", [], "POST", "/panel/api/nodes/mtls/ca", null],
    ["trustNodeMtlsCa", ["pem"], "POST", "/panel/api/nodes/mtls/trustCA", {"caCert": "pem"}],
    ["reloadNodeMtlsClient", [], "POST", "/panel/api/nodes/mtls/reloadClient", null],
    ["getNodeWebCert", ["X"], "GET", "/panel/api/nodes/webCert/X", null],
    ["getNodeCertFingerprint", [{"address": "a"}], "POST", "/panel/api/nodes/certFingerprint", {"address": "a"}],
    ["getRemoteNodeInbounds", [{"address": "a"}], "POST", "/panel/api/nodes/inbounds", {"address": "a"}],
    ["restartNodeXray", ["X"], "POST", "/panel/api/nodes/restartXray/X", null],
    ["restartNodePanel", ["X"], "POST", "/panel/api/nodes/restartPanel/X", null],
    ["updateNodePanels", [[1]], "POST", "/panel/api/nodes/updatePanel", {"ids": [1], "dev": false}],
    ["getFactoryDefaultSettings", [], "POST", "/panel/api/setting/factoryDefaults", null],
    ["validateRegex", ["a+"], "POST", "/panel/api/setting/validateRegex", {"regex": "a+"}],
    ["testSmtp", [], "POST", "/panel/api/setting/testSmtp", null],
    ["testTelegramBot", [], "POST", "/panel/api/setting/testTgBot", null],
    ["getTelegramBotCapabilities", [], "POST", "/panel/api/setting/tgBotCapabilities", null],
    ["testDiscordBot", [], "POST", "/panel/api/setting/testDiscord", null],
    ["testWechat", [], "POST", "/panel/api/setting/testWechat", null],
    ["getApiTokens", [], "GET", "/panel/api/setting/apiTokens", null],
    ["createApiToken", [{"name": "n"}], "POST", "/panel/api/setting/apiTokens/create", {"name": "n"}],
    ["deleteApiToken", ["X", "admin"], "POST", "/panel/api/setting/apiTokens/delete/X", {"expectedScope": "admin"}],
    ["setApiTokenEnabled", ["X", false, "admin"], "POST", "/panel/api/setting/apiTokens/setEnabled/X", {"enabled": false, "expectedScope": "admin"}]
])('%s', async (name, args, method, url, body) => {
    const { request } = await send(name, args);
    expect([request.method.toUpperCase(), request.url]).toEqual([method, url]);
    if (body !== null) {
        expect(decode(request)).toEqual(body);
    }
});
