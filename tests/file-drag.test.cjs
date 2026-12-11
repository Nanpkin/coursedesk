const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../ui/desk.js'),'utf8');
const helper=source.slice(source.indexOf('function enableFileDrag('),source.indexOf('function renderLibrary('));
function element(parent=null){
    const listeners=new Map();
    return {parent,isConnected:true,classList:new Set(),setPointerCapture(){},append(){},remove(){},setAttribute(){},
        contains(node){return node===this || !!node.parent && this.contains(node.parent);},
        closest(selector){return selector==='button' && this.button?this:null;},
        addEventListener(type,callback){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(callback);},
        removeEventListener(type,callback){listeners.get(type)?.delete(callback);},
        async emit(type,event){for(const callback of [...(listeners.get(type)||[])])await callback(event);}
    };
}
function setup(){
    const row=element(),info=element(row),name=element(info),open=element(row);
    name.button=true;
    row.classList.remove=key=>row.classList.delete(key);
    let resolveFile;
    const prepared=new Promise(resolve=>{resolveFile=resolve;});
    const calls=[],notices=[];
    const scope=vm.createContext({uid:'account',downloadUrl:()=>'/resource',el:()=>element(),setTimeout,clearTimeout,
        notice:text=>notices.push(text),call(action){calls.push(action);return action==='prepareDrag'?prepared:Promise.resolve();}});
    vm.runInContext(helper,scope);
    scope.enableFileDrag(row,info,name,open,'打开文件',{name:'讲义.PDF',c:{},type:'pdf'},'account');
    const pointer={button:0,buttons:1,pointerType:'mouse',pointerId:7,target:name,clientX:1,clientY:1};
    return {row,name,pointer,calls,notices,resolveFile};
}
test('a click or a small movement keeps the normal open action',async()=>{
    const {row,name,pointer,calls,resolveFile}=setup();
    await row.emit('pointerdown',pointer);
    await name.emit('pointermove',{...pointer,clientX:3});
    await name.emit('pointerup',pointer);
    resolveFile();
    assert.deepEqual(calls,['prepareDrag']);
    await row.emit('click',{detail:1,preventDefault:()=>assert.fail('Click was suppressed')});
});
test('drag starts only while held and suppresses the subsequent pointer click',async()=>{
    const {row,name,pointer,calls,resolveFile}=setup();
    await row.emit('pointerdown',pointer);
    const drag=name.emit('pointermove',{...pointer,clientX:15});
    resolveFile();
    await drag;
    assert.deepEqual(calls,['prepareDrag','dragResource']);
    let suppressed=false;
    await row.emit('click',{detail:1,preventDefault(){suppressed=true;},stopImmediatePropagation(){}});
    assert.equal(suppressed,true);
});
test('releasing during download keeps the prepared file available for another drag',async()=>{
    const {row,name,pointer,calls,notices,resolveFile}=setup();
    await row.emit('pointerdown',pointer);
    const drag=name.emit('pointermove',{...pointer,clientX:15});
    await name.emit('pointerup',pointer);
    resolveFile();
    await drag;
    assert.deepEqual(calls,['prepareDrag']);
    assert.equal(notices.length,1);
});
