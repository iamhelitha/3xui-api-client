/**
 * 3x-ui v3 moved or removed several /panel/api/inbounds routes. Methods with an
 * exact v3 equivalent use it and fall back on older panels; the rest explain
 * the 404.
 */

const ThreeXUI = require('../../index.js');

const notFound = () => {
    const error = new Error('Request failed with status code 404');
    error.response = { status: 404, data: '' };
    return error;
};

/** A token client whose requests are answered by `panel(method, url)`. */
function makeClient(panel) {
    const client = new ThreeXUI('http://localhost:2053', { token: 'test-token' });
    const calls = [];
    client.api.request = jest.fn(async ({ method, url }) => {
        calls.push(`${method.toUpperCase()} ${url}`);
        const data = panel(method, url);
        if (data === undefined) {
            throw notFound();
        }
        return { data };
    });
    return { client, calls };
}

const ok = { success: true, msg: '', obj: null };
const mapped = [
    ['getOnlineClients', [], 'POST /panel/api/clients/onlines', 'POST /panel/api/inbounds/onlines'],
    ['getLastOnline', [], 'POST /panel/api/clients/lastOnline', 'POST /panel/api/inbounds/lastOnline'],
    ['getClientIps', ['a'], 'POST /panel/api/clients/ips/a', 'POST /panel/api/inbounds/clientIps/a'],
    ['clearClientIps', ['a'], 'POST /panel/api/clients/clearIps/a', 'POST /panel/api/inbounds/clearClientIps/a'],
    ['resetClientTraffic', [3, 'a'], 'POST /panel/api/clients/resetTraffic/a', 'POST /panel/api/inbounds/3/resetClientTraffic/a'],
    ['createBackup', [], 'POST /panel/api/backuptotgbot', 'GET /panel/api/inbounds/createbackup']
];

test.each(mapped)('%s uses the v3 route, or the v2 route on an older panel', async (name, args, v3, v2) => {
    const modern = makeClient(() => ok);
    await modern.client[name](...args);
    expect(modern.calls).toEqual([v3]);

    const legacy = makeClient((method, url) => (`${method.toUpperCase()} ${url}` === v2 ? ok : undefined));
    await legacy.client[name](...args);
    expect(legacy.calls).toEqual([v3, v2]);
});

test('getClientIps returns plain strings from v3 and v2 answers', async () => {
    const modern = makeClient(() => ({ success: true, obj: [{ ip: '1.2.3.4', time: 't', node: '' }] }));
    expect((await modern.client.getClientIps('a')).obj).toEqual(['1.2.3.4']);
    const text = makeClient(() => ({ success: true, obj: '["5.6.7.8"]' }));
    expect((await text.client.getClientIps('a')).obj).toEqual(['5.6.7.8']);
});

test.each([
    ['addClient', [{ id: 1, settings: '{"clients":[]}' }], 'addModernClient'],
    ['deleteClient', [1, 'uuid'], 'deleteModernClient'],
    ['getClientTrafficsById', ['uuid'], 'getClientTrafficsByEmail'],
    ['deleteDepletedClients', [1], 'deleteDepletedModernClients'],
    ['getCustomGeos', [], 'no longer supported']
])('%s explains a 404 from a v3 panel', async (name, args, hint) => {
    const { client } = makeClient(() => undefined);
    await expect(client[name](...args)).rejects.toMatchObject({
        message: expect.stringContaining(hint),
        response: { status: 404 }
    });
});

test('a failure other than 404 is not retried on the v2 route', async () => {
    const { client, calls } = makeClient(() => {
        throw new Error('socket hang up');
    });
    await expect(client.getOnlineClients()).rejects.toThrow('socket hang up');
    expect(calls).toHaveLength(1);
});
