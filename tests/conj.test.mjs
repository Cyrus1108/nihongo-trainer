import test from 'node:test';
import assert from 'node:assert/strict';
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
