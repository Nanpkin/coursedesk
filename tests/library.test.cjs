const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'../ui/library.js'),'utf8');
const context=vm.createContext({});
vm.runInContext(code+'\nglobalThis.library=resourceLibrary;',context);
const lib=context.library;
const samples=[{name:'讲义10.pdf'},{name:'讲义2.pptx'},{name:'目录',dir:true}];
assert.deepEqual(Array.from(lib.sorted(samples,'name',false),x=>x.name),['目录','讲义2.pptx','讲义10.pdf']);
assert.deepEqual(Array.from(lib.sorted(samples,'name',true),x=>x.name),['目录','讲义10.pdf','讲义2.pptx']);
assert.deepEqual(Array.from(lib.sorted(samples,'type',false),x=>x.name),['目录','讲义10.pdf','讲义2.pptx']);
assert.equal(lib.sorted(samples,'default',true),samples);

const course={key:'a',name:'高等数学',files:[
    {name:'学期说明',id:'10',parentId:'',type:'pdf',path:''},
    {name:'练习',dir:true,id:'2',parentId:'',path:'',full:'练习'},
    {name:'练习',dir:true,id:'1',parentId:'',path:'',full:'练习'},
    {name:'空目录',dir:true,id:'3',parentId:'',path:'',full:'空目录'},
    {name:'微积分第２次作业.PDF',id:'12',parentId:'2',type:'pdf',path:'练习'},
    {name:'春季试题',id:'11',parentId:'1',type:'pdf',path:'练习'}
]};
const tree=lib.tree(course);
assert.equal([...tree.children.get('')].map(x=>x.id).join(','),'10,2,1,3');
assert.equal(tree.children.get('2')[0].id,'12');
assert.equal(tree.children.get('1')[0].id,'11');
assert.equal(tree.children.has('3'),false);
assert.notEqual(lib.key(tree.directories.get('1')),lib.key(tree.directories.get('2')));
assert.equal(lib.search(tree.entries,'微积作业 2 pdf')[0].id,'12');
assert.equal(lib.search(tree.entries,'高数 春题')[0].id,'11');
assert.equal(lib.search(tree.entries,'chemistry').length,0);
assert.equal(lib.search([{name:'Lecture Notes.pdf',c:course}],'lecutre').length,1);
assert.equal([...lib.upgradeStars([course],[JSON.stringify(['a','folder','练习'])])][0],lib.key(tree.directories.get('2')));
const old={key:'a',name:'高等数学',files:[{name:'课堂笔记',id:'15',path:'讲义 / 章节'}]};
const oldTree=lib.tree(old);
const parentId=oldTree.entries.find(n=>n.name==='课堂笔记').parentId;
assert.equal(oldTree.directories.get(parentId).name,'章节');
assert.equal(oldTree.children.get('')[0].name,'讲义');
const oldStar=lib.key(oldTree.directories.get(parentId));
const refreshed={...old,files:[
    {dir:true,id:'21',parentId:'',name:'讲义',path:'',full:'讲义'},
    {dir:true,id:'22',parentId:'21',name:'章节',path:'讲义',full:'讲义 / 章节'}
]};
assert.equal([...lib.upgradeStars([refreshed],[oldStar])][0],lib.key(lib.tree(refreshed).directories.get('22')));
console.log('PASS library structure, ordering, migration, and fuzzy search');
