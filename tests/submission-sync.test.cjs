const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../ui/desk.js'),'utf8');
const handler=source.slice(source.indexOf("bridge?.addEventListener('message'"),source.indexOf('function el('));
const sync=source.slice(source.indexOf('async function sync('),source.indexOf('\n}',source.indexOf('async function sync('))+2);

test('submission requests manual sync immediately or after the current sync',async()=>{
    let receive;
    const calls=[];
    const scope=vm.createContext({
        bridge:{addEventListener:(name,fn)=>{receive=fn;}},
        busy:false,submissionSyncPending:false,performance,
        $:()=>({}),render(){},scheduleSync(){},requestReminders(){},
        call:async action=>{assert.equal(action,'resumeAccount');return null;},
        notice:message=>calls.push(message)
    });
    vm.runInContext(handler+sync,scope);
    const submit=()=>receive({data:{homeworkSubmitted:true}});
    // With no account, only manual sync displays a login prompt.
    submit();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls.length,1);
    const running=scope.sync(true);
    submit();
    assert.equal(scope.submissionSyncPending,true);
    await running;
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls,Array(2).fill('请先登录超星，再同步课程。'));
    assert.equal(scope.submissionSyncPending,false);
    assert.equal(scope.busy,false);
});
