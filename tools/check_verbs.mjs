import {readFileSync} from 'node:fs';
const raw=JSON.parse(readFileSync(new URL('./data/verbs-table.json',import.meta.url),'utf8'));
const expected={pack:'verbs-table',points:[],items:[],verbTable:{verbs:raw.verbs.map(({w,r,cls,zh,skip,k})=>({w,r,cls,zh,...(skip?.length?{skip}:{}),...(k?.length?{k}:{})}))}};
const actual=readFileSync(new URL('../content/verbs-table.json',import.meta.url),'utf8').replace(/\r\n/g,'\n');   // git 在 Windows 上检出成 CRLF（core.autocrlf、* text=auto），比之前换回 LF
const canonical=JSON.stringify(expected,null,2)+'\n';
if(actual!==canonical) throw Error('content/verbs-table.json differs from the exact projection of tools/data/verbs-table.json');
console.log(`页面词表逐字一致：${expected.verbTable.verbs.length} 个`);
