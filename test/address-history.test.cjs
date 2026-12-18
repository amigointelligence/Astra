'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {findHistoryMatches,historyUrl}=require('../src/main/address-history.cjs');
const item=(url,title='',visitedAt=1)=>({url,title,visitedAt});

test('address history ranks exact or prefix URLs before title matches and returns the canonical destination',()=>{
  const history=[item('https://elsewhere.test/','example docs',9),item('https://www.example.test/Docs','Reference',2),item('https://example.test/','Home',1)];
  const matches=findHistoryMatches(history,'EXAMPLE');
  assert.deepEqual(matches.map(row=>row.url),['https://www.example.test/Docs','https://example.test/','https://elsewhere.test/']);
  assert.equal(matches[0].display,'example.test/Docs');
  assert.equal(matches[2].display,'');
  assert.equal(findHistoryMatches(history,'example.test')[0].url,'https://example.test/');
  assert.equal(findHistoryMatches(history,'https://www.Example.test/D')[0].display,'https://www.example.test/Docs');
  assert.equal(findHistoryMatches(history,'example.test/d')[0].display,'');
  assert.equal(findHistoryMatches(history,'example docs')[0].url,'https://elsewhere.test/');
});

test('address history filters sensitive URLs and limits duplicate or excessive results',()=>{
  for(const url of ['file:///private','javascript:alert(1)','https://site.test/login','https://site.test/callback','https://site.test/path?access_token=secret','https://user:pass@site.test/'])assert.equal(historyUrl(url),'');
  const rows=Array.from({length:10},(_,i)=>item('http://example.test/'+i,'',i));
  assert.deepEqual(findHistoryMatches([rows[0],...rows],'example').map(row=>row.url),rows.slice(4).reverse().map(row=>row.url));
  assert.deepEqual(findHistoryMatches(rows,'https://'),[]);
  assert.deepEqual(findHistoryMatches(rows,'  '),[]);
  assert.deepEqual(findHistoryMatches(rows,'y'.repeat(2049)),[]);
});
