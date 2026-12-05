import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const Core=createRequire(import.meta.url)('../app/core.js');
const v=(w,r,cls)=>({w,r,cls});
const cases=[
['書く','かく','u','masu','書きます'],['飲む','のむ','u','nai','飲まない'],['買う','かう','u','nai','買わない'],['話す','はなす','u','te','話して'],['泳ぐ','およぐ','u','ta','泳いだ'],['待つ','まつ','u','pot','待てる'],['死ぬ','しぬ','u','vol','死のう'],['遊ぶ','あそぶ','u','ba','遊べば'],['休む','やすむ','u','imp','休め'],['行く','いく','u','te','行って'],['食べる','たべる','ru','pass','食べられる'],['見る','みる','ru','caus','見させる'],['する','する','suru','pot','できる'],['勉強する','べんきょうする','suru','nai','勉強しない'],['来る','くる','kuru','masu','来ます'],['来る','くる','kuru','nai','来ない'],['帰る','かえる','u','pot','帰れる'],['切る','きる','u','nai','切らない'],['走る','はしる','u','te','走って'],['知る','しる','u','nai','知らない'],['入る','はいる','u','masu','入ります'],['要る','いる','u','nai','要らない'],['ある','ある','u','nai','ない'],
];
for(const [w,r,c,k,want] of cases)test(`${w} ${k}`,()=>assert.equal(Core.conj(v(w,r,c),k).w[0],want));
test('来る读音按活用交替',()=>{for(const [k,r] of Object.entries({masu:'きます',nai:'こない',te:'きて',pot:'こられる',ba:'くれば',imp:'こい'}))assert.equal(Core.conj(v('来る','くる','kuru'),k).r[0],r)});
test('使役被动一类有两种，す结尾只有一种',()=>{assert.deepEqual(Core.conj(v('書く','かく','u'),'cpass').w,['書かせられる','書かされる']);assert.deepEqual(Core.conj(v('話す','はなす','u'),'cpass').w,['話させられる'])});
test('辞书形原样返回',()=>assert.deepEqual(Core.conj(v('書く','かく','u'),'dict'),{w:['書く'],r:['かく']}));
test('未知活用形拒绝',()=>assert.throws(()=>Core.conj(v('書く','かく','u'),'bad')));
const pool=JSON.parse(readFileSync(new URL('../content/verbs-table.json',import.meta.url),'utf8')).verbTable.verbs;
test('出表固定随机源可复现、互不重复且至多八行',()=>{const rand=()=>0.37,a=Core.makeConjTable(pool,{forms:['masu','te'],classes:['u','ru','suru','kuru'],gaps:'half',random:rand}),b=Core.makeConjTable(pool,{forms:['masu','te'],classes:['u','ru','suru','kuru'],gaps:'half',random:rand});assert.deepEqual(a,b);assert.ok(a.rows.length<=8);assert.equal(new Set(a.rows.map(x=>x.verb.w)).size,a.rows.length)});
test('出表不选择范围以外的类别，词少时按实际数量出',()=>{const small=pool.filter(v=>v.w==='帰る');const t=Core.makeConjTable(small,{forms:['masu'],classes:['u'],gaps:'half',random:()=>0});assert.equal(t.rows.length,1);assert.equal(t.rows[0].verb.w,'帰る');assert.equal(Core.makeConjTable(small,{forms:['masu'],classes:['ru'],random:()=>0}).rows.length,0)});
test('辞书形不作为空格列，默认练五种形',()=>{const t=Core.makeConjTable(pool,{random:()=>0.2});assert.deepEqual(t.forms,['masu','te','ta','nai','pot']);assert.ok(t.rows.every(row=>row.cells.every(c=>c.form!=='dict')))});
test('少、一半、全空档位只随机可用格，skip格不参与空格统计',()=>{const x=pool.find(v=>v.skip?.length);assert.ok(x);for(const gaps of ['few','half','all']){const t=Core.makeConjTable([x],{forms:['masu','pot'],classes:[x.cls],gaps,random:()=>0.1});const row=t.rows[0];for(const c of row.cells.filter(c=>c.skip))assert.equal(c.blank,false);assert.equal(t.blankCount,row.cells.filter(c=>c.blank).length);if(gaps==='all')assert.equal(t.blankCount,row.cells.filter(c=>!c.skip).length)}});
test('判分接受汉字、假名、片假名和内部空格，首尾空白不影响答案',()=>{const c=Core.conj({w:'書く',r:'かく',cls:'u'},'te');for(const s of ['書いて','かいて','カイテ','  書 い て  '])assert.equal(Core.checkConj(c,s),true);assert.equal(Core.checkConj(c,'書かれて'),false)});
test('判分接受使役被动两种形式，不接受空答案',()=>{const c=Core.conj({w:'書く',r:'かく',cls:'u'},'cpass');assert.equal(Core.checkConj(c,'書かせられる'),true);assert.equal(Core.checkConj(c,'書かされる'),true);assert.equal(Core.checkConj(c,'  '),false)});


