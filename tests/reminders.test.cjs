const test=require('node:test');
const assert=require('node:assert/strict');
const {defaultReminders,reminderStages,reminderPlan,rememberDelivery}=require('../ui/reminders.js');
const hour=3600000,day=24*hour,now=Date.UTC(2026,10,20);
const all={enabled:true,newSoon:true,checkStages:true,...Object.fromEntries(reminderStages.map(([key])=>[key,true]))};
function task(due,key='a'){return {key,due};}
test('each enabled threshold is checked only at launch and delivered once',()=>{
    const due=now+8*day,t=task(due);
    let ledger={};
    assert.equal(reminderPlan([t],ledger,all,now).next,0);
    for(const [key,offset] of reminderStages){
        const at=due-offset;
        const plan=reminderPlan([t],ledger,all,at);
        assert.equal(plan.deliveries.length,1);assert.equal(plan.deliveries[0].stage,key);
        rememberDelivery(ledger,plan.deliveries[0]);
        ledger=JSON.parse(JSON.stringify(ledger));
        assert.equal(reminderPlan([t],ledger,all,at+1000).deliveries.length,0);
    }
    assert.equal(reminderPlan([t],ledger,all,due).next,0);
});
test('sleep catch-up uses only the closest enabled missed threshold',()=>{
    const t=task(now+hour);
    const ledger={};
    const plan=reminderPlan([t],ledger,all,now);
    assert.equal(plan.deliveries[0].stage,'2h');
    assert.equal(plan.deliveries[0].sent.length,7);
    rememberDelivery(ledger,plan.deliveries[0]);
    assert.equal(reminderPlan([t],ledger,all,now+10).deliveries.length,0);
});
test('newly discovered urgent work and threshold combine without duplicates',()=>{
    const t=task(now+20*hour);
    const ledger={a:{due:Math.floor(t.due/60000),sent:[],newPending:true}};
    const plan=reminderPlan([t],ledger,{...defaultReminders,checkStages:true},now);
    assert.equal(plan.deliveries.length,1);
    assert.equal(plan.deliveries[0].isNew,true);
    assert.equal(plan.deliveries[0].stage,'1d');
    rememberDelivery(ledger,plan.deliveries[0]);
    assert.equal(reminderPlan([t],ledger,defaultReminders,now).deliveries.length,0);
    assert.equal(plan.next,0);
});
test('background sync does not send deadline stages or consume them with new notices',()=>{
    const t=task(now+hour);
    const ledger={a:{due:Math.floor(t.due/60000),sent:[],newPending:true}};
    const plan=reminderPlan([t],ledger,{...all,checkStages:false},now);
    assert.equal(plan.deliveries[0].isNew,true);
    assert.equal(plan.deliveries[0].stage,'');
    rememberDelivery(ledger,plan.deliveries[0]);
    assert.equal(reminderPlan([t],ledger,{...all,checkStages:false},now).deliveries.length,0);
    assert.equal(reminderPlan([t],ledger,all,now).deliveries[0].stage,'2h');
});
test('new reminder works independently and disabled/expired deadlines never fire',()=>{
    const t=task(now+6*day);
    const ledger={a:{due:Math.floor(t.due/60000),sent:[],newPending:true}};
    const none={enabled:true,newSoon:true};
    assert.equal(reminderPlan([t],ledger,none,now).deliveries[0].isNew,true);
    assert.equal(reminderPlan([t],ledger,{...none,newSoon:false},now).deliveries.length,0);
    assert.equal(reminderPlan([t],ledger,{...all,enabled:false},now).next,0);
    assert.equal(reminderPlan([task(now-1)],ledger,all,now).deliveries.length,0);
});
test('deadline changes rearm reminders and batches are ordered by urgency',()=>{
    const a=task(now+hour),b=task(now+3*hour,'b');
    const ledger={a:{due:Math.floor((a.due+day)/60000),sent:['2h'],newPending:false}};
    assert.deepEqual(reminderPlan([b,a],ledger,all,now).deliveries.map(x=>x.task.key),['a','b']);
});
test('timed personal tasks are scheduled, deduplicated and rearmed after a deadline change',()=>{
    const due=now+2*hour;
    const t={...task(due),personal:true,alert:'60'};
    const ledger={};
    assert.equal(reminderPlan([t],ledger,defaultReminders,now).next,due-hour);
    const first=reminderPlan([t],ledger,defaultReminders,due-hour);
    assert.equal(first.deliveries.length,1);
    rememberDelivery(ledger,first.deliveries[0]);
    assert.equal(reminderPlan([t],ledger,defaultReminders,due-1000).deliveries.length,0);
    assert.equal(reminderPlan([{...t,alert:'off'}],{},defaultReminders,now).next,0);
    assert.equal(reminderPlan([{...t,due:due+hour}],ledger,defaultReminders,now).next,due);
});
test('deadline reminders handle a sleeping client and ignore old tasks',()=>{
    const t={...task(now),personal:true,alert:'0'};
    assert.equal(reminderPlan([t],{},defaultReminders,now+60000).deliveries.length,1);
    assert.equal(reminderPlan([t],{},defaultReminders,now+2*day).deliveries.length,0);
});
