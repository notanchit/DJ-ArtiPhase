import test from 'node:test'
import assert from 'node:assert/strict'
import {eligible,indian,languageOf} from '../src/languages.js'
import {planSet} from '../src/dj.js'

test('Indian mix can include Spanish without including English or untagged songs',()=>{
  const tags=[...indian,'Spanish']
  const allowed=name=>eligible({duration:90,language:languageOf(name)},tags)
  for(const name of ['Pawan_Singh','Chaiyya Chaiyya','Nusrat Fateh Ali Khan','Karan_Aujla','Don_Omar'])assert.ok(allowed(name))
  assert.ok(!allowed('Dua Lipa'))
  assert.ok(!allowed('Unknown track'))
  assert.ok(eligible({duration:90,language:'Other'},[]))
})

test('language shuffle switches between comparable matches without forcing extreme tempo changes',()=>{
  const a={language:'Hindi',bpm:120,energy:65,duration:90,mids:[]}
  const b={...a},c={...a,language:'Spanish'}
  assert.equal(planSet([a],[b,c],0,1,false,[],true).track,c)
  c.bpm=170
  assert.equal(planSet([a],[b,c],0,1,false,[],true).track,b)
})
