/**
 * Xray, balancers and server routes (3x-ui v3): each method calls the right route with the right encoding.
 */

const ThreeXUI = require('../../index.js');

function send(name, args) {
    const client = new ThreeXUI('http://localhost:2053', { token: 'test-token' });
    client.api.request = jest.fn(async () => ({ data: name === 'getMigrationFile' ? Buffer.from('dump') : { success: true } }));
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
    ["getXrayDefaultJsonConfig", [], "GET", "/panel/api/xray/getDefaultJsonConfig", null],
    ["manageNord", ["X", {"countryId": 1}], "POST", "/panel/api/xray/nord/X", {"countryId": "1"}],
    ["managePia", ["X", {"username": "u"}], "POST", "/panel/api/xray/pia/X", {"username": "u"}],
    ["testOutbounds", [[{"tag": "a"}], {"mode": "http"}], "POST", "/panel/api/xray/testOutbounds", {"outbounds": "[{\"tag\":\"a\"}]", "mode": "http"}],
    ["getBalancerStatus", [["a", "b"]], "POST", "/panel/api/xray/balancerStatus", {"tags": "a,b"}],
    ["setBalancerOverride", ["a", ""], "POST", "/panel/api/xray/balancerOverride", {"tag": "a", "target": ""}],
    ["testRoute", [{"domain": "a", "port": 443}], "POST", "/panel/api/xray/routeTest", {"domain": "a", "port": "443"}],
    ["getGeodataFiles", [], "GET", "/panel/api/xray/geodata/files", null],
    ["getGeodataCategories", [{"file": "geosite.dat"}], "GET", "/panel/api/xray/geodata/categories?file=geosite.dat", null],
    ["getGeodataEntries", [{"file": "g.dat", "code": "x"}], "GET", "/panel/api/xray/geodata/entries?file=g.dat&code=x", null],
    ["validateGeodata", [["geosite:a"], "domain"], "POST", "/panel/api/xray/geodata/validate", {"tokens": "geosite:a", "kind": "domain"}],
    ["getOutboundSubscriptions", [], "GET", "/panel/api/xray/outbound-subs", null],
    ["addOutboundSubscription", [{"url": "u", "enabled": false}], "POST", "/panel/api/xray/outbound-subs", {"url": "u", "enabled": "false"}],
    ["updateOutboundSubscription", ["X", {"url": "u"}], "POST", "/panel/api/xray/outbound-subs/X", {"url": "u"}],
    ["deleteOutboundSubscription", ["X"], "DELETE", "/panel/api/xray/outbound-subs/X", null],
    ["refreshOutboundSubscription", ["X"], "POST", "/panel/api/xray/outbound-subs/X/refresh", null],
    ["moveOutboundSubscription", ["X", "up"], "POST", "/panel/api/xray/outbound-subs/X/move", {"dir": "up"}],
    ["parseOutboundSubscription", [{"url": "u"}], "POST", "/panel/api/xray/outbound-subs/parse", {"url": "u"}],
    ["getSubBalancers", [], "GET", "/panel/api/sub-balancers", null],
    ["addSubBalancer", [{"remark": "r", "inboundIds": [1, 2], "memberWeights": {"1": 2}}], "POST", "/panel/api/sub-balancers", {"remark": "r", "inboundIds": ["1", "2"], "memberWeights": "{\"1\":2}"}],
    ["updateSubBalancer", ["X", {"remark": "r"}], "POST", "/panel/api/sub-balancers/X", {"remark": "r"}],
    ["deleteSubBalancer", ["X"], "DELETE", "/panel/api/sub-balancers/X", null],
    ["getRealityWatches", [], "GET", "/panel/api/realityWatch/list", null],
    ["getRealityWatch", ["X"], "GET", "/panel/api/realityWatch/status/X", null],
    ["saveRealityWatch", ["X", {"auto": true, "spares": []}], "POST", "/panel/api/realityWatch/save/X", {"auto": true, "spares": []}],
    ["switchRealityTarget", ["X", "t:443"], "POST", "/panel/api/realityWatch/switch/X", {"target": "t:443"}],
    ["testRealityTarget", ["t:443"], "POST", "/panel/api/realityWatch/test", {"target": "t:443"}],
    ["getOpenApiSpec", [], "GET", "/panel/api/openapi.json", null],
    ["getFail2banStatus", [], "GET", "/panel/api/server/fail2banStatus", null],
    ["getNetworkInterfaces", [], "GET", "/panel/api/server/networkInterfaces", null],
    ["getMetricHistory", ["X", "X"], "GET", "/panel/api/server/history/X/X", null],
    ["getOverviewHistory", ["X"], "GET", "/panel/api/server/overviewHistory/X", null],
    ["getXrayMetricsState", [], "GET", "/panel/api/server/xrayMetricsState", null],
    ["getXrayMetricsHistory", ["X", "X"], "GET", "/panel/api/server/xrayMetricsHistory/X/X", null],
    ["getXrayObservatory", [], "GET", "/panel/api/server/xrayObservatory", null],
    ["getXrayObservatoryHistory", ["X", "X"], "GET", "/panel/api/server/xrayObservatoryHistory/X/X", null],
    ["getPanelUpdateInfo", [], "GET", "/panel/api/server/getPanelUpdateInfo", null],
    ["getPanelUpdateStatus", [], "GET", "/panel/api/server/getUpdateStatus", null],
    ["getMigrationFile", [], "GET", "/panel/api/server/getMigration", null],
    ["getNodeDescendants", [], "GET", "/panel/api/server/descendants", null],
    ["updatePanel", [], "POST", "/panel/api/server/updatePanel", {"dev": "false"}],
    ["setUpdateChannel", [true], "POST", "/panel/api/server/setUpdateChannel", {"dev": "true"}],
    ["getAmneziaWgLogs", ["X", "f"], "POST", "/panel/api/server/amneziawglogs/X", {"filter": "f"}],
    ["getCertHash", [{"certFile": "/c"}], "POST", "/panel/api/server/getCertHash", {"certFile": "/c"}],
    ["getRemoteCertHash", ["a:443"], "POST", "/panel/api/server/getRemoteCertHash", {"server": "a:443"}],
    ["scanRealityTarget", [{"target": "t"}], "POST", "/panel/api/server/scanRealityTarget", {"target": "t"}],
    ["scanRealityTargets", [["a", "b"]], "POST", "/panel/api/server/scanRealityTargets", {"targets": "a,b"}],
    ["getServerClientIps", [], "GET", "/panel/api/server/clientIps", null],
    ["mergeServerClientIps", [[{"clientEmail": "a"}]], "POST", "/panel/api/server/clientIps", [{"clientEmail": "a"}]]
])('%s', async (name, args, method, url, body) => {
    const { request } = await send(name, args);
    expect([request.method.toUpperCase(), request.url]).toEqual([method, url]);
    if (body !== null) {
        expect(decode(request)).toEqual(body);
    }
});

test('getMigrationFile returns the bytes, and rejects a refusal', async () => {
    const { result, request } = await send('getMigrationFile', []);
    expect(result.toString()).toBe('dump');
    expect(request.responseType).toBe('arraybuffer');

    const client = new ThreeXUI('http://localhost:2053', { token: 'test-token' });
    client.api.request = jest.fn(async () => ({ data: Buffer.from('{"success":false,"msg":"no"}') }));
    await expect(client.getMigrationFile()).rejects.toThrow('did not return a file');
});
