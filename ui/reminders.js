// Deadline stages are evaluated only when the native host grants the day's first launch.
const reminderStages=[
    ['7d',7*864e5,'7 天'],['5d',5*864e5,'5 天'],['3d',3*864e5,'3 天'],
    ['2d',2*864e5,'2 天'],['1d',864e5,'1 天'],['12h',12*3600e3,'12 小时'],['2h',2*3600e3,'2 小时']
];
const defaultReminders={enabled:true,newSoon:true,'7d':false,'5d':false,'3d':false,'2d':false,'1d':true,'12h':false,'2h':true};
function reminderPlan(tasks,ledger,options,now){
    const deliveries=[];
    let next=0;
    if(!options.enabled)return {deliveries,next};
    for(const task of tasks){
        if(!Number.isFinite(task.due)||!task.due)continue;
        const due=Math.floor(task.due/60000);
        const prior=ledger[task.key]||{};
        const sent=prior.due===due?new Set(prior.sent||[]):new Set();
        if(task.personal && task.alert!=='auto'){
            if(task.alert==='off')continue;
            const minutes=Number(task.alert);
            if(!Number.isFinite(minutes)||minutes<0)continue;
            const event=task.due-minutes*60000,code='lead:'+minutes;
            if(sent.has(code))continue;
            if(event>now){next=next?Math.min(next,event):event;continue;}
            if(now-event>86400000 || (minutes>0 && now>task.due))continue;
            deliveries.push({task,due,isNew:false,stage:code,label:minutes===0?'到期':minutes===1440?'提前 1 天':'提前 '+minutes+' 分钟',sent:[...sent,code]});
            continue;
        }
        if(task.due<=now)continue;
        const stages=options.checkStages?reminderStages.filter(([key])=>options[key]):[];
        const passed=stages.filter(([,offset])=>task.due-offset<=now);
        const closest=passed.at(-1);
        const isNew=!!(options.newSoon && prior.newPending && (!options.newSoonDays || task.due-now<=options.newSoonDays*864e5));
        if(isNew || closest && !sent.has(closest[0])){
            deliveries.push({task,due,isNew,stage:closest?.[0]||'',label:closest?.[2]||'',
                // Receiving a closer reminder supersedes the older thresholds.
                sent:[...new Set([...sent,...passed.map(([key])=>key)])]});
        }
    }
    deliveries.sort((a,b)=>a.task.due-b.task.due);
    return {deliveries,next};
}
function rememberDelivery(ledger,item){
    ledger[item.task.key]={due:item.due,sent:item.sent,newPending:false};
}
function courseUpdates(current,previous,options){
    if(!previous)return [];
    const changes=[];
    if(options.gradeUpdates){
        const old=new Map(previous.tasks.map(t=>[taskKey(current,t),t]));
        for(const task of current.tasks){
            const prior=old.get(taskKey(current,task));
            if(!prior)continue;
            const before=gradeStatus(prior),after=gradeStatus(task);
            const returned=/退回|重做/.test(task.status);
            const result=before.type==='pending' && (returned || ['graded','reviewed','unpublished'].includes(after.type));
            const score=after.type==='graded' && (['reviewed','unpublished'].includes(before.type)
                || before.type==='graded' && prior.earnedScore!==task.earnedScore);
            if(result||score)changes.push({title:'作业批改更新',body:[current.name,task.name,after.label].join(' · ')});
        }
    }
    if(options.fileUpdates && previous.filesTime && current.filesTime!==previous.filesTime){
        const files=new Map(previous.files.filter(f=>!f.dir).map(f=>[String(f.id),f]));
        for(const file of current.files){
            if(file.dir)continue;
            const prior=files.get(String(file.id));
            if(prior && prior.name===file.name && prior.path===file.path)continue;
            changes.push({title:prior?'课程资料变更':'新课程资料',body:[current.name,file.path,file.name].filter(Boolean).join(' · ')});
        }
    }
    return changes;
}
if(typeof module==='object' && module.exports)module.exports={reminderStages,defaultReminders,reminderPlan,rememberDelivery};
