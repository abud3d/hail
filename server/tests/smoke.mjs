import assert from 'node:assert/strict';

const base = process.argv[2];
if (!base) throw new Error('Pass the URL of an isolated test deployment.');
const api = new URL('api.php', base);
async function call(action, {data, credential, cookie, expected = 200} = {}) {
  const url = new URL(api);
  url.searchParams.set('action', action);
  if (action === 'review' && !data) url.searchParams.set('place', place);
  const headers = {};
  if (credential) headers.Authorization = 'Bearer ' + credential;
  if (cookie) headers.Cookie = cookie;
  if (data) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, {method: data ? 'POST' : 'GET', headers,
    body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(12000)});
  assert.equal(response.status, expected, action);
  if (action === 'stream' && response.ok) return response;
  return {payload: await response.json(), headers: response.headers};
}

function events(response) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return {
    async next() {
      while (true) {
        while (!buffer.includes('\n\n')) {
          const {value, done} = await reader.read();
          assert.equal(done, false, 'stream disconnected');
          buffer += value;
        }
        const end = buffer.indexOf('\n\n');
        const event = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (event.startsWith('data: ')) return JSON.parse(event.slice(6));
        assert.ok(event.startsWith(':'), 'expected an SSE event or comment');
      }
    },
    close: () => reader.cancel()
  };
}

const place = 'qa' + Date.now().toString(36) + '-one';
const stops = [{name: 'First', point: [41.69, 27.52]}, {name: 'Second', point: [41.73, 27.55]}];
const creation = {name: 'Coordinator', title: 'Integration test', stops,
  creation_key: Array.from(crypto.getRandomValues(new Uint8Array(32)), v => v.toString(16).padStart(2, '0')).join('')};
const {payload: owner} = await call('create', {data: creation, expected: 201});
const {payload: retried} = await call('create', {data: creation, expected: 201});
assert.equal(retried.invite, owner.invite);
assert.equal(retried.id, owner.id);
const {payload: guest} = await call('join', {data: {name: 'Participant', invite: owner.invite}, expected: 201});
assert.deepEqual(guest.trip.stops, stops);
await call('stream', {expected: 401});
const ownerStream = events(await call('stream', {credential: owner.credential}));
const guestStream = events(await call('stream', {credential: guest.credential}));
assert.equal((await ownerStream.next()).members.length, 2);
assert.equal((await guestStream.next()).members.length, 2);
await call('rename', {credential: guest.credential, data: {name: 'الاسم الجديد', id: owner.id}});
for (const eventStream of [ownerStream, guestStream]) {
  const members = (await eventStream.next()).members;
  assert.equal(members[0].name, 'Coordinator');
  assert.equal(members[1].name, 'الاسم الجديد');
}

if (process.env.HAIL_TEST_STREAM_CAP === '2') {
  await call('stream', {credential: guest.credential, expected: 503});
}
const meeting = {name: 'Meeting', point: [41.71, 27.53]};
await call('meeting', {credential: guest.credential, data: {meeting}, expected: 403});
await call('meeting', {credential: owner.credential, data: {meeting}});
assert.deepEqual((await ownerStream.next()).meeting, meeting);
assert.deepEqual((await guestStream.next()).meeting, meeting);
await call('location', {credential: guest.credential, data: {point: [41.72, 27.52]}});
assert.deepEqual((await ownerStream.next()).members[1].location, [41.72, 27.52]);
assert.deepEqual((await guestStream.next()).members[1].location, [41.72, 27.52]);
await call('stop', {credential: guest.credential, data: {}});
assert.equal((await ownerStream.next()).members[1].location, null);
assert.equal((await guestStream.next()).members[1].location, null);
await call('advance', {credential: owner.credential, data: {active: 0}});
const next = await guestStream.next();
assert.equal(next.active, 1);
assert.equal(next.meeting, null);
await call('advance', {credential: owner.credential, data: {active: 0}, expected: 409});
await Promise.all([ownerStream.close(), guestStream.close()]);

const rating = await call('review', {data: {place, rating: 5}});
const cookie = rating.headers.get('set-cookie').split(';')[0];
assert.match(rating.headers.get('set-cookie'), /httponly/i);
await call('review', {cookie, data: {place, rating: 4}});
await call('review', {cookie, data: {place, comment: 'Integration test'}});
const shared = await call('review');
assert.equal(shared.payload.rating, 0);
assert.equal(shared.payload.total, 1);
assert.equal(shared.payload.average, 4);
assert.deepEqual(shared.payload.comments, ['Integration test']);
const feed = (await call('contributions')).payload.items.filter(item => item.place === place);
assert.equal(feed.length, 2);
assert.ok(feed.some(item => item.kind === 'rating' && item.value === 4 && item.time > 0));
assert.ok(feed.some(item => item.kind === 'comment' && item.value === 'Integration test'));
await call('proposal', {cookie, expected: 201, data: {name: 'Test place', note: '', point: [41.7, 27.5]}});

console.log('PASS: SQLite reviews, invite, independent live streams, GPS sharing and stop, organizer authorization and station advancement.');
