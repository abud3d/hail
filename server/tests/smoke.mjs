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

const {proof} = (await call('community')).payload;
await call('review', {data:{place,rating:5}, expected:422});
await new Promise(resolve=>setTimeout(resolve,2100));
await call('review', {data:{place,rating:5, proof, website:'bot'}, expected:422});
const rating = await call('review', {data: {place, rating: 5, proof}});
const cookie = rating.headers.get('set-cookie').split(';')[0];
assert.match(rating.headers.get('set-cookie'), /httponly/i);
await call('review', {cookie, data:{place,rating:2,comment:'Invalid',email:'incorrect',proof},expected:422});
assert.equal((await call('review',{cookie})).payload.rating,5);
await call('review', {cookie, data: {place, rating:4, name:'Test map label', comment:'Integration test',
  displayName:'كاتب تجريبي',email:'reviewer@example.test',proof}});
const shared = await call('review');
assert.equal(shared.payload.rating, 0);
assert.equal(shared.payload.total, 1);
assert.equal(shared.payload.average, 4);
assert.deepEqual(shared.payload.comments, []);
assert.deepEqual((await call('review',{cookie})).payload.pending,['Integration test']);
const feed = (await call('contributions')).payload.items.filter(item => item.place === place);
assert.equal(feed.length, 1);
assert.ok(feed.some(item => item.kind === 'rating' && item.value === 4 && item.time > 0));
await call('proposal', {cookie, expected: 201, data: {name:'Test place',note:'',point:[41.7,27.5],displayName:'كاتب تجريبي',email:'proposer@example.test',proof}});
assert.deepEqual((await call('community')).payload.places,[]);
const own = (await call('contributions',{cookie})).payload.items;
assert.equal(own.find(item=>item.kind==='comment').status,'pending');
assert.equal(own.find(item=>item.kind==='proposal').status,'pending');
assert.equal(own.find(item=>item.kind==='comment').alias,'كاتب تجريبي');
assert.equal(own.find(item=>item.kind==='proposal').alias,'كاتب تجريبي');
assert.doesNotMatch(JSON.stringify(own),/example\.test/);
await call('metrics',{data:{metric:'category:faydat'}});

if (process.env.HAIL_TEST_ADMIN_PASSWORD) {
  const adminUrl = new URL('api.php?action=admin', base);
  const headers = {Authorization:'Basic '+Buffer.from('admin:'+process.env.HAIL_TEST_ADMIN_PASSWORD).toString('base64')};
  assert.equal((await fetch(adminUrl)).status,401);
  const login = await fetch(adminUrl,{headers});
  assert.equal(login.status,200);
  const overview = await login.text();
  assert.match(overview,/النظرة العامة/);
  assert.doesNotMatch(overview,/Test map label|Test place/);
  const readView = async view => {
    const url = new URL(adminUrl);
    url.searchParams.set('view',view);
    const response = await fetch(url,{headers});
    assert.equal(response.status,200);
    return response.text();
  };
  const comments = await readView('comments');
  const proposals = await readView('places');
  assert.match(comments,/Test map label/);
  assert.match(comments,/reviewer@example\.test/);
  assert.doesNotMatch(comments,/Test place/);
  assert.match(proposals,/Test place/);
  assert.match(proposals,/proposer@example\.test/);
  assert.doesNotMatch(proposals,/Test map label/);
  assert.match(await readView('stats'),/التصنيف · فياض/);
  assert.match(await readView('add-place'),/إضافة ونشر/);
  assert.match(await readView('catalog'),/catalog-search/);
  assert.match(await readView('categories'),/إضافة قسم/);
  assert.match(await readView('content'),/home_title/);
  const csrf = comments.match(/name="csrf" value="([^"]+)"/)[1];
  const commentId = comments.match(/name="op" value="comment">\s*<input type="hidden" name="id" value="(\d+)"/)[1];
  const proposalId = proposals.match(/<summary>Test place[^<]*<\/summary>[\s\S]*?name="id" value="(\d+)"/)[1];
  async function adminPost(fields, expected=303) {
    const response = await fetch(adminUrl,{method:'POST',headers,redirect:'manual',body:new URLSearchParams(fields)});
    assert.equal(response.status,expected,await response.text());
    return response.headers.get('location');
  }
  await adminPost({op:'comment',status:'approved',id:commentId},403);
  await adminPost({csrf,op:'comment',status:'approved',id:commentId});
  assert.deepEqual((await call('review')).payload.comments,['Integration test']);
  assert.deepEqual((await call('review')).payload.commentAuthors,['كاتب تجريبي']);
  await adminPost({csrf,op:'category',name:'رحلات طبيعية'});
  await adminPost({csrf,op:'place',status:'approved',id:proposalId,name:'Test place',lat:'27.5',lon:'41.7',category:'رحلات طبيعية'});
  await adminPost({csrf,op:'place',name:'Admin place',lat:'27.6',lon:'41.8'});
  await adminPost({csrf,op:'content',home_title:'عنوان تجريبي',more_intro:'وصف المزيد'});
  const redirect = await adminPost({csrf,op:'catalog-edit',place:'sample-key',name:'اسم جديد',
    description:'معلومات جديدة',categories:'قسم أول\nقسم ثان',lat:'27.55',lon:'41.75'});
  assert.match(redirect,/view=catalog.*place=sample-key/);
  await adminPost({csrf,op:'catalog-edit',place:'managed-'+proposalId,name:'Test place',
    description:'وصف معدل',categories:'رحلات طبيعية',lat:'27.5',lon:'41.7'});
  const published = (await call('community')).payload;
  assert.deepEqual(published.categories,['رحلات طبيعية']);
  assert.equal(published.places.length,2);
  assert.equal(published.places[0].category,'رحلات طبيعية');
  assert.equal(published.places[0].note,'وصف معدل');
  assert.equal(published.content.home_title,'عنوان تجريبي');
  assert.equal(published.content.secret,undefined);
  assert.deepEqual(published.placeEdits['sample-key'],{name:'اسم جديد',description:'معلومات جديدة',
    categories:['قسم أول','قسم ثان'],point:[41.75,27.55]});
}
console.log('PASS: trips, SQLite ratings, moderation, anonymous aliases, bot checks and metrics.');
