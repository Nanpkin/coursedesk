const $=id=>document.getElementById(id);
const bridge=window.chrome?.webview, pending=new Map();
let sequence=0, uid='', state={courses:[],issues:[],time:0}, tab='tasks', filter='pending', busy=false;
let connected=false;
let prefs={},folder=null;
const defaults={soonDays:7,autoSync:true,minutes:30,firstMonth:3,secondMonth:9,manualRequests:32,autoRequests:4,batchWidth:16,filesHours:6};
const deskStyles=new Map([
    ['journal',['日期手帐','按截止日翻阅作业']],
    ['graphite',['石墨清单','紧凑列表，日期右对齐']],
    ['board',['课程卡片墙','每门课一组卡片']],
    ['reader',['暖砂阅读','宽行距，适合长标题']],
    ['grid',['蓝图网格','并排浏览每份作业']]
]);
const savedStyle=localStorage.getItem('deskStyle');
let deskStyle=deskStyles.has(savedStyle)?savedStyle:'journal';
document.documentElement.dataset.style=deskStyle;
function storedObject(key,fallback={}){
    try{
        const value=JSON.parse(localStorage.getItem(key)||'null');
        return value&&typeof value==='object'&&!Array.isArray(value)?value:fallback;
    }catch{return fallback;}
}
let settings={shortcut:'Ctrl+Alt+K',...defaults,...storedObject('deskSettings')};
if(typeof settings.shortcut!=='string')settings.shortcut='Ctrl+Alt+K';
settings.reminders={...defaultReminders,...settings.reminders};
let syncAnchor=Date.now(),nextSync=0,needsRender=false;
let submissionSyncPending=false;
const views={tasks:{},calendar:{},files:{},favorites:{}}, downloads=new Map(), opening=new Set();
let noticeTimer=0;
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
function playMotion(node,frames,options){
    if(!node || !node.animate || reducedMotion.matches || document.hidden)return;
    const old=node.getAnimations().find(a=>a.id==='desk-interaction');
    if(old)old.cancel();
    const animation=node.animate(frames,{duration:240,easing:'cubic-bezier(.18,.84,.25,1)',...options});
    animation.id='desk-interaction';
}
function animateRows(direction=1){
    if(reducedMotion.matches || document.hidden)return;
    const rows=$('rows');
    playMotion(rows,[{opacity:.65,transform:'translateX('+direction*12+'px)'},{opacity:1,transform:'none'}]);
    if($('contentScroll').scrollTop<1)
        for(const [i,item] of [...rows.querySelectorAll('.row,.empty')].slice(0,8).entries())
            playMotion(item,[{opacity:.3,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{delay:i*24,fill:'backwards'});
}
reducedMotion.addEventListener('change',()=>{
    if(reducedMotion.matches)for(const a of document.getAnimations())if(a.id==='desk-interaction')a.cancel();
});
function notice(text,undo){
    clearTimeout(noticeTimer);
    const box=$('notice');box.replaceChildren();
    if(!text)return;
    box.append(el('span',text));
    playMotion(box,[{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'none'}]);
    if(undo)box.append(button('撤销',()=>{undo();notice('');}));
    box.append(button('关闭',()=>notice('')));
    noticeTimer=setTimeout(()=>box.replaceChildren(),undo?8000:5000);
}
function call(action,params={}) {
    return new Promise((resolve,reject)=>{
        if(!bridge) {reject(Error('请从 CourseDesk.exe 打开工作台。')); return;}
        const id=String(++sequence);
        let timeout;
        if(['hotkey','notifyReminder','scheduleReminder','exitApp','claimStartupReminder'].includes(action))timeout=setTimeout(()=>{
            pending.delete(id);reject(Error('工作台没有响应请求，请重新打开新版课序后再试。'));
        },5000);
        pending.set(id,{resolve,reject,timeout}); bridge.postMessage({id,action,...params});
    });
}
bridge?.addEventListener('message',({data})=>{
    if(data.homeworkSubmitted){
        if(busy)submissionSyncPending=true;
        else sync();
        return;
    }
    if(data.reminderDue){requestReminders();return;}
    if(data.syncDue){
        if(settings.autoSync && !busy && nextSync && Date.now()>=nextSync)sync(true);
        return;
    }
    if(data.loginDone) {sync(); return;}
    const p=pending.get(data.id);
    if(p) {clearTimeout(p.timeout);pending.delete(data.id); data.error ? p.reject(Error(data.error)) : p.resolve(data.result);}
});
function el(tag,text,cls) {
    const node=document.createElement(tag); if(text!=null) node.textContent=text;
    if(cls) node.className=cls; return node;
}
function button(label,handler,cls) {
    const b=el('button',label,cls);
    b.onclick=async()=>{try{await handler(b);}catch(e){notice(e.message);}};
    return b;
}
function restore(account) {
    const changed=uid!==(account||'');
    if(changed) {
        notice('');
        if($('updateSheet').open)$('updateSheet').close();
        views.tasks={}; views.calendar={}; views.files={}; views.favorites={}; folder=null; filter='pending';
        if($('todoEditor').open)$('todoEditor').close();
        if($('daySheet').open)$('daySheet').close();
        selectedDay=dayKey(Date.now());
        $('search').value=$('course').value='';
    }
    uid=account||''; prefs=storedObject('deskPrefs:'+uid);
    if(uid){
        const first=storedObject('deskPrefs:');
        if(Array.isArray(first.todos) && first.todos.length){
            const known=new Set(personalList().map(t=>t.id));
            prefs.todos=personalList().concat(first.todos.filter(t=>!known.has(t.id)));
            localStorage.setItem('deskPrefs:'+uid,JSON.stringify(prefs));
            delete first.todos;localStorage.setItem('deskPrefs:',JSON.stringify(first));
        }
    }
    if(prefs.selected!=null&&!Array.isArray(prefs.selected))delete prefs.selected;
    const saved=uid&&storedObject('courseDesk:'+uid,null);
    state=saved&&Array.isArray(saved.courses)?saved:{courses:[],issues:[],time:0};
    if(!Array.isArray(state.issues))state.issues=[];
    state.courses=state.courses.filter(c=>c&&typeof c.key==='string'&&typeof c.name==='string');
    if(prefs.selected && !prefs.termAnchors){
        prefs.termAnchors=Object.fromEntries(prefs.selected.map(key=>[key,state.time||Date.now()]));
        savePrefs();
    }
    for(const c of state.courses){c.tasks=(Array.isArray(c.tasks)?c.tasks:[]).filter(t=>t&&typeof t==='object').map(normalizeCachedTask);if(!Array.isArray(c.files))c.files=[];}
    refreshCourses();requestReminders();
    if(changed || !routes.length)resetHistory();
}
function refreshCourses() {
    const select=$('course'), prior=select.value;
    select.replaceChildren(new Option('全部课程',''));
    for(const c of visibleCourses()) select.add(new Option(c.name,c.key));
    if(visibleCourses().some(c=>c.key===prior)) select.value=prior;
    render();
}
function scheduleSync(completed=false) {
    if(!bridge)return;
    const period=settings.minutes*60000;
    const elapsed=Math.max(0,Date.now()-syncAnchor);
    const periods=completed?Math.floor(elapsed/period)+1:1;
    nextSync=settings.autoSync && !busy?syncAnchor+periods*period:0;
    call('scheduleSync',{value:String(nextSync)}).catch(e=>notice(e.message));
}
async function sync(automatic=false,startup=false) {
    if(busy){if(startup){startupCheckReady=true;requestReminders();}return;}
    const started=performance.now();
    syncAnchor=Date.now();
    busy=true; $('sync').disabled=$('login').disabled=true;
    scheduleSync();
    render();
    try {
        const account=await call('resumeAccount');
        connected=!!account;
        render();
        if(!account) {if(!automatic)notice('请先登录超星，再同步课程。'); return;}
        if(uid!==account) restore(account);
        const limit=automatic?settings.autoRequests:settings.manualRequests;
        const waiting=[];
        let active=0,requests=0;
        const get=async url=>{
            if(active>=limit)await new Promise(resolve=>waiting.push(resolve));
            else active++;
            requests++;
            try{return await call('get',{url});}
            finally{
                if(waiting.length)waiting.shift()();
                else active--;
            }
        };
        const list=courses(await get(courseApi));
        const old=new Map(state.courses.map(c=>[c.key,c]));
        const hadBaseline=!!state.time;
        const issues=[], taskJobs=[], fileJobs=[];
        for(const c of list) {
            const prior=old.get(c.key);
            Object.assign(c,{tasks:prior?.tasks||[],files:prior?.files||[],filesTime:prior?.filesTime||0});
            if(prefs.selected && !prefs.selected.includes(c.key))continue;
            for(const [key,label,read] of [['tasks','作业',assignments],['files','资料',materials]]) {
                if(automatic && key==='files' && Date.now()-c.filesTime<settings.filesHours*3600e3)continue;
                (key==='tasks'?taskJobs:fileJobs).push(async()=>{
                    try {
                        c[key]=await read(c,get,settings.batchWidth);
                        if(key==='tasks')resolveMissingYears(c,prior);
                        if(key==='files')c.filesTime=Date.now();
                    }catch(e){
                        issues.push(c.name+' · '+label+'：'+e.message+(prior?' 已保留上次结果。':' 本次未取得数据。'));
                    }
                });
            }
        }
        const taskReads=Promise.all(taskJobs.map(run=>run()));
        let filesPending=true;
        const fileReads=Promise.all(fileJobs.map(run=>run())).finally(()=>{filesPending=false;});
        await taskReads;
        for(const c of list){
            const previous=new Map((old.get(c.key)?.tasks||[]).map(t=>[taskKey(c,t),t]));
            for(const t of c.tasks){
                const cached=previous.get(taskKey(c,t));
                if(!cached || cached.name!==t.name)continue;
                if(cached.scoreVersion===scoreVersion){
                    if(t.totalScore==null && cached.totalScore!=null)t.totalScore=cached.totalScore;
                    if(cached.status===t.status){
                        t.scoreCheckedAt=cached.scoreCheckedAt;
                        if(t.earnedScore==null && !awaitingGrade(t.status) && !hiddenGrade(t.status) && !['pending','unpublished'].includes(t.gradeState)){
                            if(Number.isFinite(cached.earnedScore)&&done(t.status)){
                                t.earnedScore=cached.earnedScore;t.gradeState='graded';t.scoreSource=cached.scoreSource;t.scoreConfidence=cached.scoreConfidence;
                            }else if(t.gradeState==='unknown' && cached.gradeState)t.gradeState=cached.gradeState;
                        }
                    }
                }
                if(cached.status===t.status && (!t.sourceExact || Math.floor(t.due/60000)===Math.floor(cached.due/60000)))
                    t.detailCheckedAt=cached.detailCheckedAt;
                retainDeadline(t,cached);
            }
        }
        // Resolve the authoritative cutoff before publishing the assignment list.
        // Revalidate active work on each sync; completed historical work is cached.
        const details=[];
        for(const c of list){
            if(prefs.selected && !prefs.selected.includes(c.key))continue;
            for(const t of c.tasks){
                if(!t.url||t.url===courseUrl(c))continue;
                const closed=done(t.status)||/已截止|已结束/.test(t.status)||t.due>0&&t.due<=Date.now();
                const submitted=done(t.status);
                const gradeInterval=gradeStatus(t).type==='graded'?864e5:30*60000;
                const gradeRefresh=submitted&&(!automatic||!t.scoreCheckedAt||Date.now()-t.scoreCheckedAt>=gradeInterval);
                if(closed&&!gradeRefresh&&t.detailCheckedAt&&(t.detailDue||Date.now()-t.detailCheckedAt<864e5))continue;
                details.push((async()=>{
                    try{mergeTaskDetail(t,await readTaskDetail(t,get));t.detailCheckedAt=Date.now();if(submitted)t.scoreCheckedAt=Date.now();}
                    catch{/* keep the last known deadline when detail is unavailable */if(closed)t.detailCheckedAt=Date.now();}
                })());
            }
        }
        await Promise.all(details);
        const tasksMs=Math.round(performance.now()-started);
        if(filesPending){
            try{
                if(await call('account')===account && filesPending){
                    state={...state,courses:list.map(c=>({...c})),issues:[...issues]};
                    refreshCourses();
                }
            }finally{await fileReads;}
        }
        const current=await call('account');
        if(current!==account){restore(current);throw Error('登录账号已变化，请重新同步。');}
        const time=Date.now();
        const changes=list.filter(c=>!prefs.selected || prefs.selected.includes(c.key))
            .flatMap(c=>courseUpdates(c,old.get(c.key),settings)).map(item=>({...item,time,unread:!$('updateSheet').open}));
        const updates=[...changes,...(state.updates||[])].slice(0,300);
        state={courses:list,issues,time,updates,syncStats:{tasksMs,totalMs:Math.round(performance.now()-started),requests}}; refreshCourses();
        if(hadBaseline)recordNewReminders(old);
        localStorage.setItem('courseDesk:'+uid,JSON.stringify(state)); localStorage.setItem('recent',uid);
        if($('updateSheet').open)renderUpdateList();
        notice(changes.length===1?changes[0].body:changes.length?'收到 '+changes.length+' 条课程更新，请查看「更新提醒」。':'');
        if(settings.windowsUpdates){
            for(const item of changes){
                try{await call('notifyReminder',{title:item.title,body:item.body});}
                catch(error){notice('课程更新已保存。'+error.message);break;}
            }
        }
    } catch(e) {notice(e.message);}
    finally {
        busy=false; if(startup)startupCheckReady=true;
        $('sync').disabled=$('login').disabled=false; render();scheduleSync(true);requestReminders();
        if(submissionSyncPending){submissionSyncPending=false;sync();}
    }
}

function renderUpdateList(){
    const list=$('updateList');
    list.replaceChildren();
    for(const item of state.updates||[]){
        const entry=el('article');
        entry.append(el('strong',item.title),el('p',item.body),el('small',new Date(item.time).toLocaleString('zh-CN')));
        list.append(entry);
    }
    if(!list.childElementCount)list.append(el('p','尚无更新提醒，可在「设置 → 待办与提醒」中订阅。'));
}
$('updateInbox').onclick=()=>{
    renderUpdateList();
    $('updateSheet').showModal();
    if(state.updates?.some(item=>item.unread)){
        for(const item of state.updates)item.unread=false;
        localStorage.setItem('courseDesk:'+uid,JSON.stringify(state));
        render();
    }
};
$('closeUpdates').onclick=()=>$('updateSheet').close();

const visibleCourses=()=>state.courses.filter(c=>!prefs.selected || prefs.selected.includes(c.key));
function savePrefs(){localStorage.setItem('deskPrefs:'+uid,JSON.stringify(prefs));requestReminders();}
function reminderTasks(){
    return makeTaskList(connected?visibleCourses():[],true).filter(t=>!done(t.status)&&!/已截止|已结束/.test(t.status)&&t.due>0&&t.alert!=='off')
        .map(t=>({...t,course:t.c.name}));
}
function reminderLedger(account=uid){
    try{return JSON.parse(localStorage.getItem('deskReminders:'+account)||'{}')||{};}catch{return {};}
}
function storeReminderLedger(account,ledger){localStorage.setItem('deskReminders:'+account,JSON.stringify(ledger));}
function recordNewReminders(old){
    const ledger=reminderLedger(),now=Date.now();
    const previous=new Set([...old.values()].flatMap(c=>(c.tasks||[]).map(t=>taskKey(c,t))));
    const current=reminderTasks();
    for(const t of current){
        if(t.personal||!settings.reminders.enabled||!settings.reminders.newSoon||previous.has(t.key)||t.due>now+settings.soonDays*864e5)continue;
        // A reappearing task with the same identifier isn't a new assignment.
        if(!Object.hasOwn(ledger,t.key))ledger[t.key]={due:Math.floor(t.due/60000),sent:[],newPending:true};
    }
    storeReminderLedger(uid,ledger);
}
let reminderRunning=false,reminderAgain=false,reminderError='',startupStageCheck=false,startupCheckReady=false;
async function requestReminders(){
    if(!bridge)return;
    if(reminderRunning){reminderAgain=true;return;}
    reminderRunning=true;
    try{
        do{
            reminderAgain=false;
            const account=uid;
            const checkStages=startupCheckReady&&startupStageCheck;
            if(startupCheckReady)startupStageCheck=false;
            if(!settings.reminders.enabled){
                await call('scheduleReminder',{value:'0'});continue;
            }
            const ledger=reminderLedger(account),tasks=reminderTasks(),now=Date.now();
            const {deliveries,next}=reminderPlan(tasks,ledger,{...settings.reminders,newSoonDays:settings.soonDays,checkStages},now);
            let retry=0;
            if(deliveries.length){
                const fresh=deliveries.filter(x=>x.isNew).length;
                const title=deliveries.length===1?(fresh?'待办即将截止':'待办提醒 · '+deliveries[0].label):'课序 · '+deliveries.length+' 项截止提醒';
                const descriptions=deliveries.slice(0,3).map(({task,isNew,label})=>(deliveries.length>1?(isNew?'新增 · ':label+' · '):'')+task.name+'（'+task.course+'） · '+(countdownOnly(task)||task.semesterEstimate?'预计 ':'')+deadlineLabel(task));
                let body=descriptions.join('\n');
                if(deliveries.length>3)body+='\n另有 '+(deliveries.length-3)+' 项待办，打开课序查看。';
                try{
                    if(await call('notifyReminder',{title,body})!=='ok')throw Error('当前程序未确认 Windows 通知，请重新打开新版课序。');
                    const latest=reminderLedger(account);
                    for(const item of deliveries)rememberDelivery(latest,item);
                    storeReminderLedger(account,latest);reminderError='';
                }catch(error){reminderError=error.message;retry=now+60000;}
            }
            if(account!==uid){reminderAgain=true;continue;}
            await call('scheduleReminder',{value:String(retry&&next?Math.min(next,retry):retry||next||0)});
        }while(reminderAgain);
    }catch(error){reminderError=error.message;}
    finally{reminderRunning=false;}
}
function resolveMissingYears(course,prior){
    const previous=new Map((prior?.tasks||[]).map(t=>[taskKey(course,t),t]));
    for(const task of course.tasks){
        const key=taskKey(course,task),cached=previous.get(key);
        if(!task.label && !task.due && cached?.yearUnknown)
            Object.assign(task,{label:cached.label,yearUnknown:true});
        if(!task.yearUnknown)continue;
        reuseDeadline(task,cached);
    }
}
let contextRow=null;
function closeTaskMenu(){
    $('taskMenu').hidden=true;contextRow=null;
}
function openTaskMenu(event,task,row){
    event.preventDefault();
    const menu=$('taskMenu'), key=taskKey(task.c,task), account=uid;
    contextRow=row;menu.hidden=false;
    const rect=row.getBoundingClientRect();
    const x=event.clientX||rect.left+18,y=event.clientY||rect.top+10;
    menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px';
    menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px';
    const hide=$('hideTask');
    hide.onclick=()=>{
        if(uid!==account)return closeTaskMenu();
        prefs.hiddenTasks=[...new Set([...(prefs.hiddenTasks||[]),key])];
        savePrefs();render();
        notice('已隐藏这条作业',()=>{prefs.hiddenTasks=prefs.hiddenTasks.filter(k=>k!==key);savePrefs();render();});
        ($('rows').querySelector('.task')||$('search')).focus();
    };
    hide.focus();
}
document.addEventListener('pointerdown',e=>{if(contextRow&&!$('taskMenu').contains(e.target))closeTaskMenu();});
document.addEventListener('keydown',e=>{if(contextRow&&e.key==='Escape'){contextRow.focus();closeTaskMenu();}});
$('contentScroll').addEventListener('scroll',closeTaskMenu);
window.addEventListener('blur',closeTaskMenu);
function category(it,now){
    if(done(it.status)) return 'submitted';
    if(/未开始|未開始/.test(it.status)) return 'upcoming';
    if(it.due && it.due<=now || /已截止|已结束/.test(it.status)) return 'expired';
    if(/重做|退回/.test(it.status)) return 'redo';
    if(!it.due)return 'undated';
    return it.due<=now+settings.soonDays*864e5?'soon':'dated';
}
const groupNames={redo:'需要重做',soon:'临近截止',dated:'稍后截止',undated:'截止时间未知',upcoming:'未开始',expired:'已截止',submitted:'已完成'};
const taskTabs={pending:'待处理',upcoming:'未开始',expired:'已截止',submitted:'已完成',all:'全部'};
let taskDeadlineRefreshAt=0;
function remainingLabel(due,now=Date.now(),estimated=false){
    if(!Number.isFinite(due)||due<=0)return '';
    const remaining=due-now;
    if(remaining<=0)return '已截止';
    const days=Math.floor(remaining/864e5),hours=Math.floor(remaining/3600e3)%24,minutes=Math.floor(remaining/60000)%60;
    const duration=days?days+' 天'+(hours?' '+hours+' 小时':''):hours?hours+' 小时'+(minutes?' '+minutes+' 分钟':''):minutes?minutes+' 分钟':'不足 1 分钟';
    return (estimated?'约剩 ':'剩 ')+duration;
}
function updateRemainingBadge(badge,now=Date.now()){
    const due=Number(badge.dataset.due),remaining=due-now;
    badge.textContent=remainingLabel(due,now,badge.dataset.estimated==='true');
    badge.dataset.urgency=remaining<=864e5?'urgent':remaining<=settings.soonDays*864e5?'soon':'later';
    const row=badge.closest('.task');
    if(row?.dataset.deadlineAria)row.setAttribute('aria-label',row.dataset.deadlineAria+'，'+badge.textContent);
}
function remainingBadge(task,now=Date.now()){
    const badge=el('span',null,'remainingTime');
    badge.dataset.due=String(task.due);
    badge.dataset.estimated=String(!!(task.semesterEstimate||countdownOnly(task)));
    badge.title='截止时间：'+deadlineLabel(task);
    updateRemainingBadge(badge,now);
    return badge;
}
function refreshTaskCountdowns(){
    if(document.hidden)return;
    const now=Date.now();
    if(tab==='tasks'&&taskDeadlineRefreshAt&&now>=taskDeadlineRefreshAt){
        const scroll=$('contentScroll').scrollTop;
        render();$('contentScroll').scrollTop=scroll;
    }
    for(const badge of document.querySelectorAll('.remainingTime[data-due]'))updateRemainingBadge(badge,now);
}
let detailVersion=0;
function detailFacts(task,pendingRead=false,message=''){
    task=semesterDeadline(task,prefs.termAnchors?.[task.c?.key],settings.firstMonth,settings.secondMonth);
    const facts=$('detailFacts');
    facts.replaceChildren();
    const grade=gradeStatus(task),verified=task.scoreVersion===scoreVersion;
    const fields=[
        ['状态',numericGradeStatus(task.status)?'已批阅':task.status],['截止时间',deadlineLabel(task)||'未提供'],
        ['作业满分',verified&&Number.isFinite(task.totalScore)?task.totalScore+' 分':pendingRead?'读取中…':'未提供'],
        ['我的得分',grade.type==='graded'?task.earnedScore+' 分':grade.type==='pending'?'待批阅':grade.type==='unpublished'?'未公布':grade.type==='reviewed'?(pendingRead?'读取中…':'未读取'):pendingRead?'读取中…':done(task.status)?'未公布':'尚未提交']
    ];
    for(const [key,value] of fields)facts.append(el('dt',key),el('dd',value));
    if(!done(task.status)&&task.due>Date.now()&&!/已截止|已结束/.test(task.status)){
        const value=el('dd');value.append(remainingBadge(task));facts.append(el('dt','剩余时间'),value);
    }
    if(task.due && countdownOnly(task))facts.append(el('p','此日期由同步时的剩余时长换算。'));
    if(message)facts.append(el('p',message));
}
function deadlineLabel(task,currentYear){
    if(!task.due)return countdownOnly(task)?'':task.label||'';
    const stamp=displayTime(task.due), year=stamp.slice(0,4);
    const prefix=task.semesterEstimate||year===currentYear?'':year+'年';
    const date=prefix+Number(stamp.slice(5,7))+'月'+Number(stamp.slice(8,10))+'日';
    return /^\d{4}-\d{2}-\d{2}$/.test(task.label)?date:date+' '+stamp.slice(11);
}
async function showDetail(it){
    if(it.personal){showTodo(it);return;}
    const version=++detailVersion, account=uid;
    $('detailTitle').textContent=it.name;$('detailCourse').textContent=it.c.name;
    $('openTask').onclick=()=>call('open',{url:it.url}).catch(e=>detailFacts(it,false,e.message));
    $('detail').showModal();detailFacts(it,true);
    try{
        if(!bridge || await call('account')!==account){detailFacts(it,false,'离线显示缓存的作业信息');return;}
        const result=await readTaskDetail(it,url=>call('get',{url}));
        if(version!==detailVersion||uid!==account)return;
        const data=mergeTaskDetail({...it},result);
        const record=state.courses.find(c=>c.key===it.c.key)?.tasks?.find(t=>t.url===it.url && t.name===it.name);
        if(record){
            mergeTaskDetail(record,result);
            record.detailCheckedAt=Date.now();
            if(done(record.status))record.scoreCheckedAt=Date.now();
            Object.assign(data,record);
            localStorage.setItem('courseDesk:'+uid,JSON.stringify(state));
        }
        detailFacts(data);render();requestReminders();
    }catch(e){if(version===detailVersion)detailFacts(it,false,e.message);}
}
$('closeDetail').onclick=()=>$('detail').close();
$('detail').onclose=()=>{detailVersion++;};
function belongs(group,key){return key==='all'||key===group||(key==='pending'&&['redo','soon','dated','undated'].includes(group));}
function taskList(items){
    const now=Date.now();
    taskDeadlineRefreshAt=0;
    const currentYear=displayTime(now).slice(0,4);
    const groups=Object.keys(groupNames);
    const entries=items.map(original=>{
        const it=semesterDeadline(original,prefs.termAnchors?.[original.c.key],settings.firstMonth,settings.secondMonth);
        return {...it,original,group:category(it,now)};
    });
    for(const it of entries){
        const boundary=it.group==='dated'?it.due-settings.soonDays*864e5:['soon','redo'].includes(it.group)?it.due:0;
        if(boundary>now&&(!taskDeadlineRefreshAt||boundary<taskDeadlineRefreshAt))taskDeadlineRefreshAt=boundary;
    }
    for(const [key,label] of Object.entries(taskTabs)){
        const count=entries.filter(it=>belongs(it.group,key)).length;
        const b=button(label,()=>{visit(()=>{filter=key;render();});$('tabs').querySelector('[aria-pressed=true]').focus();});
        b.append(el('span',count,'tabcount'));
        b.setAttribute('aria-pressed',String(key===filter)); $('tabs').append(b);
    }
    for(const group of groups){
        if(!belongs(group,filter)) continue;
        const list=entries.filter(it=>it.group===group);
        if(!list.length) continue;
        list.sort((a,b)=>group==='expired'?(b.due-a.due):((a.due||Infinity)-(b.due||Infinity)||a.c.name.localeCompare(b.c.name,'zh')||a.name.localeCompare(b.name,'zh')));
        const section=el('section',null,'taskgroup '+group);
        const heading=el('h2',group==='soon'?groupNames.soon+' · '+settings.soonDays+' 天内':groupNames[group]);
        heading.append(el('small',list.length));section.append(heading);$('rows').append(section);
        const buckets=new Map();
        for(const it of list){
            const day=it.due?displayTime(it.due).slice(0,10):'';
            const byDay=deskStyle==='journal' && day;
            const byCourse=deskStyle==='board';
            let parent=section;
            if(byDay || byCourse){
                const key=byCourse?it.c.key:day;
                if(!buckets.has(key)){
                    const block=el('div',null,byCourse?'courseCard':'journalDay');
                    const dateTitle=deadlineLabel({...it,label:day},currentYear);
                    block.append(el('h3',byCourse?it.c.name:dateTitle));
                    const rows=el('div',null,'bucketRows');
                    block.append(rows);section.append(block);buckets.set(key,rows);
                }
                parent=buckets.get(key);
            }
            const row=button('',()=>showDetail(it.original),'row task');
            if(!it.personal){
                row.oncontextmenu=e=>openTaskMenu(e,it,row);
                row.onkeydown=e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))openTaskMenu(e,it,row);};
            }
            const info=el('div',null,'info');
            info.append(el('strong',it.name));
            if(!byCourse)info.append(el('small',it.c.name));
            const end=el('div',null,'end');
            const label=deadlineLabel(it,currentYear);
            const visibleDate=byDay?(label.split(' ')[1]||''):label;
            if(visibleDate)end.append(el('span',visibleDate,'due'));
            const grade=it.personal?{type:'personal',label:it.status}:gradeStatus(it);
            if(byDay){
                row.dataset.deadlineAria=[it.name,it.c.name,label,grade.label].join('，');
                row.setAttribute('aria-label',row.dataset.deadlineAria);
            }
            if(group==='submitted'){
                const badge=el('span',null,'gradeBadge');badge.dataset.grade=grade.type;
                if(grade.type==='graded'){
                    badge.append(el('strong',String(it.earnedScore)),el('small',Number.isFinite(it.totalScore)?' / '+it.totalScore+' 分':' 分'));
                    badge.title=Number.isFinite(it.totalScore)?'实际得分 / 满分':'已公布的实际得分';
                }else badge.textContent=grade.label;
                end.append(badge);
            }else{
                const meta=el('span',null,'taskDeadlineMeta');
                if(it.due>now&&group!=='expired'){
                    const countdown=remainingBadge(it,now);
                    meta.append(countdown);
                    if(byDay)row.setAttribute('aria-label',row.dataset.deadlineAria+'，'+countdown.textContent);
                }
                meta.append(el('span',it.status,group==='redo'?'tag urgent':'tag'));
                end.append(meta);
            }
            row.append(info,end,el('span','›','chevron'));parent.append(row);
        }
    }
}
function openLibraryLocation(courseKey,id=''){
    visit(()=>{
        if(tab==='favorites')switchTab('files');
        folder=id?{course:courseKey,id}:null;
        $('course').value=courseKey;
        $('search').value='';
        render();
    });
    $('crumb').querySelector('button:last-of-type')?.focus();
}
function libraryCrumbs(course,tree){
    const crumbs=$('crumb');
    crumbs.setAttribute('aria-label','资料位置');
    crumbs.append(button('全部课程',()=>openLibraryLocation('')));
    const route=[],visited=new Set();
    let current=tree.directories.get(folder?.id);
    while(current&&!visited.has(current.id)){
        route.unshift(current);
        visited.add(current.id);
        current=tree.directories.get(current.parentId);
    }
    const segments=[{name:course.name,id:''},...route];
    for(const [index,item] of segments.entries()){
        const divider=el('span','›','crumb-divider');
        divider.setAttribute('aria-hidden','true');
        const segment=index===segments.length-1?el('span',item.name):button(item.name,()=>openLibraryLocation(course.key,item.id));
        if(index===segments.length-1)segment.setAttribute('aria-current','location');
        crumbs.append(divider,segment);
    }
}
const fileDisplay={view:localStorage.getItem('fileView')==='grid'?'grid':'list',
    field:localStorage.getItem('fileSort')||'default',descending:localStorage.getItem('fileDescending')==='true'};
if(![...$('fileSort').options].some(opt=>opt.value===fileDisplay.field))fileDisplay.field='default';
$('fileSort').onchange=()=>{
    fileDisplay.field=$('fileSort').value;localStorage.setItem('fileSort',fileDisplay.field);render();animateRows();
};
$('fileOrder').onclick=()=>{
    fileDisplay.descending=!fileDisplay.descending;localStorage.setItem('fileDescending',String(fileDisplay.descending));render();animateRows();
};
for(const [id,view] of [['fileList','list'],['fileGrid','grid']])$(id).onclick=()=>{
    if(fileDisplay.view===view)return;
    fileDisplay.view=view;localStorage.setItem('fileView',view);render();animateRows();
};
function resourceIcon(item){
    const ext=item.dir?'':resourceLibrary.extension(item);
    const icon=el('span',null,'resourceIcon');
    icon.setAttribute('role','img');
    icon.setAttribute('aria-label',item.dir?'文件夹':(ext||'普通')+'文件');
    icon.title=icon.getAttribute('aria-label');
    if(item.dir){icon.classList.add('folderIcon');return icon;}
    const types=[['pdf',['PDF']],['sheet',['XLS','XLSX','CSV']],['slides',['PPT','PPTX']],
        ['media',['PNG','JPG','JPEG','WEBP','GIF','MP3','MP4','MOV','WAV']],['archive',['ZIP','7Z','RAR','TAR','GZ']]];
    icon.classList.add(types.find(([,extensions])=>extensions.includes(ext))?.[0]||'documentIcon');
    icon.append(el('b',ext.slice(0,5)||'文件'));
    return icon;
}
function enableFileDrag(row,info,name,open,label,it,account,prefetch=true){
    row.classList.add('draggableFile');
    open.title=name.title=label+' · 可拖到其他窗口';
    let suppressClick=false;
    row.addEventListener('click',event=>{
        if(suppressClick && event.detail){event.preventDefault();event.stopImmediatePropagation();}
    },true);
    row.addEventListener('dragstart',event=>event.preventDefault());
    row.addEventListener('pointerdown',down=>{
        suppressClick=false;
        if(down.button!==0 || down.pointerType!=='mouse' ||
            down.target.closest('.star,.fileLocation') ||
            (down.target.closest('button') && !name.contains(down.target) && !open.contains(down.target)))return;
        const origin=down.target.closest('button')||row;
        const startX=down.clientX,startY=down.clientY,id=down.pointerId;
        const payload={url:downloadUrl(it.c,it),name:it.name,type:it.type||'',account};
        // A press can become either an open or a drag. Both use the same temporary file.
        const prepare=()=>call('prepareDrag',payload).then(()=>null,error=>error);
        const prepared=prefetch?prepare():null;
        let held=true,started=false;
        origin.setPointerCapture(id);
        function release(event){
            if(event.pointerId!==id)return;
            held=false;
            origin.removeEventListener('pointermove',move);
            origin.removeEventListener('pointerup',release);
            origin.removeEventListener('pointercancel',release);
            origin.removeEventListener('lostpointercapture',release);
        }
        async function move(event){
            if(event.pointerId!==id || !(event.buttons&1) || started ||
                Math.max(Math.abs(event.clientX-startX),Math.abs(event.clientY-startY))<5)return;
            started=suppressClick=true;
            row.classList.add('preparingDrag');
            const status=el('small','正在准备拖出的文件…','dragStatus');
            status.setAttribute('role','status');
            const timer=setTimeout(()=>info.append(status),250);
            try{
                const error=await (prepared||prepare());
                if(error)throw error;
                if(uid!==account || !row.isConnected)return;
                if(held)await call('dragResource',payload);
                else notice('文件已就绪，再拖动即可加入。');
            }catch(e){if(uid===account)notice(e.message);}
            finally{clearTimeout(timer);status.remove();row.classList.remove('preparingDrag');}
        }
        origin.addEventListener('pointermove',move);
        for(const type of ['pointerup','pointercancel','lostpointercapture'])origin.addEventListener(type,release);
    });
}
function renderLibrary(courses,q){
    const favorites=tab==='favorites',selection=$('course').value;
    const trees=courses.map(c=>resourceLibrary.tree(c));
    const previous=prefs.stars||[];
    const stars=previous.length?resourceLibrary.upgradeStars(courses,previous):new Set();
    if(previous.some(key=>!stars.has(key))){
        prefs.stars=[...stars];savePrefs();
    }
    let items;
    if(q || favorites){
        items=trees.flatMap(tree=>tree.entries);
        if(favorites)items=items.filter(it=>stars.has(resourceLibrary.key(it)));
        if(q)items=resourceLibrary.search(items,q);
    }else if(!selection && courses.length>1){
        const roots=courses.map((c,index)=>({c,name:c.name,dir:true,total:trees[index].children.get('')?.length||0}));
        for(const root of resourceLibrary.sorted(roots,fileDisplay.field,fileDisplay.descending)){
            const c=root.c;
            const row=button('',()=>openLibraryLocation(c.key),'row courseFolder');
            const info=el('div',null,'info');
            info.append(el('strong',c.name),el('small',root.total+' 项'));
            row.append(resourceIcon(root),info,el('span','›','disclosure'));
            $('rows').append(row);
        }
        return;
    }else if(courses.length){
        const [c]=courses,[tree]=trees;
        if(folder && (folder.course!==c.key || !tree.directories.has(folder.id)))folder=null;
        libraryCrumbs(c,tree);
        items=tree.children.get(folder?.id||'')||[];
    }else return;

    for(const it of resourceLibrary.sorted(items,fileDisplay.field,fileDisplay.descending)){
        const key=resourceLibrary.key(it), saved=stars.has(key);
        const row=el('div',null,'row fileRow'),info=el('div',null,'info');
        const account=uid,job=account+key;
        async function openItem(){
            if(it.dir){openLibraryLocation(it.c.key,it.id);return;}
            if(opening.has(job))return;
            opening.add(job);
            showOpenState(true);
            try{
                if(await call('account')!==account || uid!==account)throw Error('请先登录同步这些资料的账号。');
                const result=await call('openResource',{url:downloadUrl(it.c,it),name:it.name,type:it.type||'',account});
                if(uid===account && result)notice(result);
            }catch(e){if(uid===account)notice(e.message);}
            finally{
                opening.delete(job);
                if(row.isConnected)showOpenState(false);
                else if(uid===account && tab!=='tasks')render();
            }
        }
        const name=button(it.name,openItem,'folderName');
        info.append(name);
        if(q || favorites){
            const location=it.c.name+(it.path?' / '+it.path:'');
            const link=button(location,()=>openLibraryLocation(it.c.key,it.parentId),'fileLocation');
            link.title='打开所在目录 · '+location;link.setAttribute('aria-label',link.title);info.append(link);
        }
        const star=button('',()=>{
            const updated=new Set(prefs.stars||[]);
            saved?updated.delete(key):updated.add(key);
            prefs.stars=[...updated];savePrefs();render();
            const buttons=[...$('rows').querySelectorAll('.star')];
            const next=buttons.find(b=>b.dataset.key===key);
            if(next)playMotion(next.firstChild,[{transform:'scale(.72) rotate(-15deg)'},{transform:'scale(1.25) rotate(8deg)',offset:.55},{transform:'none'}]);
            (next||buttons[0]||$('search')).focus();
        },'star');
        const starIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');
        starIcon.setAttribute('viewBox','0 0 24 24');starIcon.setAttribute('aria-hidden','true');
        const outline=document.createElementNS(starIcon.namespaceURI,'polygon');
        outline.setAttribute('points','12,2.5 14.8,8.6 21.5,9.4 16.5,14 17.8,20.6 12,17.3 6.2,20.6 7.5,14 2.5,9.4 9.2,8.6');
        starIcon.append(outline);star.append(starIcon);
        star.dataset.key=key;star.title=(saved?'取消收藏':'收藏')+' '+it.name;star.setAttribute('aria-label',star.title);star.setAttribute('aria-pressed',String(saved));
        const icon=resourceIcon(it);
        const open=button('',openItem,'openFolder');
        const label=(it.dir?'打开目录 ':'打开文件 ')+it.name;
        open.title=name.title=label;
        open.setAttribute('aria-label',label);
        open.append(icon);row.append(open);
        if(!it.dir)enableFileDrag(row,info,name,open,label,it,account,settings.filePrefetch!==false);
        row.addEventListener('click',event=>{
            if(!event.target.closest('button') && !window.getSelection()?.toString())name.click();
        });
        function showOpenState(active){
            name.textContent=active?'正在打开… '+it.name:it.name;
            name.setAttribute('aria-busy',String(active));
            name.setAttribute('aria-disabled',String(active));
            open.setAttribute('aria-disabled',String(active));
        }
        if(opening.has(job))showOpenState(true);
        row.append(info,star);
        if(!it.dir){
            const job=uid+key;
            const b=button(downloads.has(job)?'下载中…':'下载',async()=>{
                if(downloads.has(job))return;
                downloads.set(job,true);b.disabled=true;b.textContent='下载中…';
                const origin=tab,account=uid;
                try{if(await call('account')!==uid)throw Error('请先登录同步这些资料的账号。');
                    const result=await call('download',{url:downloadUrl(it.c,it),name:it.name});
                    if(tab===origin && uid===account && result && result!=='已取消下载')notice(result);
                }catch(e){if(tab===origin && uid===account)notice(e.message);
                }finally{downloads.delete(job);render();}
            });
            b.disabled=downloads.has(job);row.append(b);
        }
        $('rows').append(row);
    }
}
const titles={tasks:'我的待办',calendar:'待办日历',files:'课程资料',favorites:'我的收藏'};
function fitFileGrid(){
    const rows=$('rows'),pane=$('contentScroll');
    if(rows.dataset.fileView!=='grid'||!rows.firstElementChild?.classList.contains('row'))return;
    const count=rows.childElementCount,width=rows.clientWidth;
    const top=rows.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop;
    const available=pane.clientHeight-top-2;
    // Prefer the largest readable icons. Measure real wrapped titles and controls
    // before accepting a layout; equal item counts can have very different heights.
    for(let icon=64;icon>=28;icon-=6){
        const padding=Math.round(icon/5)-2,gap=Math.round(icon/8);
        const minCard=132+(icon-28)*2;
        const maxCols=Math.max(1,Math.min(count,Math.floor((width+gap)/(minCard+gap))));
        const lines=Math.ceil(count/maxCols);
        rows.style.setProperty('--icon-size',icon+'px');
        rows.style.setProperty('--card-pad',padding+'px');
        rows.style.setProperty('--card-gap',gap+'px');
        rows.style.setProperty('--grid-cols',maxCols);
        // Even a one-line title and folder glyph cannot fit below this bound.
        if(lines*(icon*.68+2*padding+20)>available)continue;
        const balanced=Math.ceil(count/lines);
        for(let cols=balanced;cols<=maxCols;cols++){
            rows.style.setProperty('--grid-cols',cols);
            if(rows.offsetHeight<=available)return;
        }
    }
    // At minimum size keep the densest column count, allowing normal scrolling.
}
new ResizeObserver(fitFileGrid).observe($('contentScroll'));
const matches=(it,q)=>[it.name,it.path,it.c.name].join(' ').toLowerCase().includes(q);
function resetFilters(){visit(()=>{folder=null;$('search').value=$('course').value='';render();});$('search').focus();}
function saveTodos(list){
    const changed={...prefs,todos:list};
    localStorage.setItem('deskPrefs:'+uid,JSON.stringify(changed));
    prefs=changed;
}
function showPersonalChange(text){
    $('todoEditor').close();render();requestReminders();notice(text);
}
$('addTodo').onclick=()=>showTodo(null,tab==='calendar'?selectedDay:null);
$('todoClose').onclick=()=>$('todoEditor').close();
$('daySheetClose').onclick=()=>$('daySheet').close();
$('todoDue').onchange=updateDeadlineInput;
$('todoName').oninput=()=>$('todoName').setCustomValidity('');
function savePersonal(markComplete){
    if(!editingTodo || editingTodo.account!==uid)return;
    const name=$('todoName').value.trim();
    if(!name){$('todoName').setCustomValidity('请输入待办标题。');$('todoName').reportValidity();return;}
    const value=$('todoDue').value;
    const due=value?Date.parse(value+'+08:00'):0;
    if(!Number.isFinite(due))return;
    const list=personalList(),old=list.find(item=>item.id===editingTodo.id);
    const toggled=old && markComplete;
    const status=toggled?(done(old.status)?'待处理':'已完成'):(old?.status||'待处理');
    const item={id:editingTodo.id||crypto.randomUUID(),name,due,note:$('todoNote').value.trim(),alert:$('todoAlert').value,status};
    saveTodos(old?list.map(t=>t.id===item.id?item:t):[...list,item]);
    if(!old && value && item.alert==='auto' && settings.reminders.newSoon && settings.reminders.enabled){
        const key='personal:'+item.id,ledger=reminderLedger();
        if(due>Date.now() && due-Date.now()<=settings.soonDays*864e5){
            ledger[key]={due:Math.floor(due/60000),sent:[],newPending:true};
            storeReminderLedger(uid,ledger);
        }
    }
    if(due)selectedDay=dayKey(due);
    if(!old){
        $('search').value=$('course').value='';
        if(tab==='tasks')filter=item.due>0 && item.due<=Date.now()?'expired':'pending';
    }
    showPersonalChange(toggled?'待办已更新为「'+status+'」':old?'待办已保存':'待办已添加');
}
$('todoForm').onsubmit=event=>{event.preventDefault();savePersonal(false);};
$('finishTodo').onclick=()=>{if($('todoForm').reportValidity())savePersonal(true);};
$('removeTodo').onclick=()=>{
    if(!editingTodo||editingTodo.account!==uid)return;
    const old=personalList().find(t=>t.id===editingTodo.id),account=uid;
    if(!old)return;
    saveTodos(personalList().filter(t=>t!==old));$('todoEditor').close();
    render();requestReminders();notice('已删除待办',()=>{
        if(uid===account){saveTodos([...personalList(),old]);render();requestReminders();}
    });
};
function render(){
    if(bridge && document.hidden){needsRender=true;return;}
    needsRender=false;
    const unread=(state.updates||[]).filter(item=>item.unread).length;
    $('updateInbox').textContent=unread?'更新提醒（'+unread+'）':'更新提醒';
    closeTaskMenu();
    const isList=tab==='tasks'||tab==='calendar';
    $('libraryTools').hidden=isList;$('addTodo').hidden=!isList;
    $('rows').dataset.fileView=isList?'':fileDisplay.view;
    $('rows').classList.toggle('calendarView',tab==='calendar');
    $('fileSort').value=fileDisplay.field;
    $('fileOrder').disabled=fileDisplay.field==='default';
    $('fileOrder').textContent=fileDisplay.descending?'降序 ↓':'升序 ↑';
    $('fileList').setAttribute('aria-pressed',String(fileDisplay.view==='list'));
    $('fileGrid').setAttribute('aria-pressed',String(fileDisplay.view==='grid'));
    for(const key of Object.keys(titles)) $(key).setAttribute('aria-current',key===tab?'page':'false');
    $('title').textContent=titles[tab];$('search').placeholder=isList?'搜索待办或课程':'搜索文件、目录或课程';
    $('today').textContent=new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
    $('sync').textContent=busy?'同步中…':'同步课程';
    $('sync').setAttribute('aria-busy',String(busy));
    $('sync').hidden=!state.time;
    $('login').hidden=!state.time&&!connected;
    $('identity').textContent=connected?'已连接超星':state.time?'正在查看本机缓存':'尚未连接超星';
    $('login').textContent=connected?'管理登录':'登录超星';
    $('manage').disabled=!state.courses.length;
    const issues=state.issues||[];$('issues').hidden=!issues.length;$('issues').querySelector('ul').replaceChildren(...issues.map(m=>el('li',m)));
    for(const id of ['tabs','crumb','rows']) $(id).replaceChildren();
    const canFilter=!!(state.time || isList && personalList().length);
    $('tabs').hidden=!canFilter||tab!=='tasks';document.querySelector('.tools').hidden=!canFilter;
    const q=$('search').value.trim().toLowerCase(), selected=$('course').value;
    const courses=visibleCourses().filter(c=>!selected || c.key===selected);
    $('reset').hidden=!q&&!selected;
    if(isList){
        const items=makeTaskList(courses,!selected).filter(it=>matches(it,q));
        if(tab==='calendar')showCalendar(items);else taskList(items);
    }
    else renderLibrary(courses,q);
    if(!$('rows').childElementCount){
        const box=el('div',null,'empty');
        if(tab==='tasks' && !state.time && !personalList().length){
            box.append(el('h2',busy?'正在读取课程':'还没有待办'));
            const b=button(connected?'同步课程作业':'登录超星同步作业',()=>connected?sync():call('login'),'action');
            b.disabled=busy;box.append(b);
        }else if(!state.time && !(isList && personalList().length)){
            box.append(el('h2',busy?'正在读取课程':'连接你的课程'));
            const b=button(connected?'同步课程':'登录超星',()=>connected?sync():call('login'),'primary');b.disabled=busy;box.append(b);
        }else if(!visibleCourses().length && state.courses.length && !(isList && personalList().length)){
            box.append(el('h2','还没有选择课程'),button('选择课程',manage));
        }else if(q){
            box.append(el('h2','没有找到匹配的结果'),button('清除筛选',resetFilters,'action'));
        }else if(tab==='favorites'){
            box.append(el('h2','暂无收藏'),el('p','在课程资料里点击星标，可收藏文件或目录。'),button('浏览课程资料',()=>navigate('files')));
        }else box.append(el('h2',tab==='tasks'?'当前分组没有待办':'这里没有资料'));
        $('rows').append(box);
    }
    fitFileGrid();
}
function switchTab(key){
    if(tab===key)return;
    notice('');
    views[tab]={query:$('search').value,course:$('course').value,scroll:$('contentScroll').scrollTop};
    tab=key;$('search').value=views[key].query||'';$('course').value=views[key].course||'';
    render();$('contentScroll').scrollTop=views[key].scroll||0;
}
function navigate(key){if(key!==tab)visit(()=>switchTab(key),false);}

// Browser entries carry only an index. Account-specific locations live in this window.
let routes=[],position=0,epoch=0,editingSearch=false;
function locationSnapshot(){
    return {tab,filter,folder,query:$('search').value,course:$('course').value};
}
function resetHistory(){
    epoch++;position=0;editingSearch=false;
    routes=[{place:locationSnapshot(),scroll:$('contentScroll').scrollTop}];
    history.replaceState({epoch,position},'');
}
function visit(change,fromTop=true,search=false){
    if(!routes.length)resetHistory();
    const pane=$('contentScroll'),current=routes[position];
    current.scroll=pane.scrollTop;
    change();
    const place=locationSnapshot();
    if(JSON.stringify(place)===JSON.stringify(current.place))return;
    if(fromTop)pane.scrollTop=0;
    if(!search)animateRows();
    if(search && editingSearch){
        routes[position]={place,scroll:pane.scrollTop};
    }else{
        routes.splice(position+1,Infinity,{place,scroll:pane.scrollTop});
        position++;
        history.pushState({epoch,position},'');
    }
    editingSearch=search;
}
window.addEventListener('popstate',({state:entry})=>{
    if(entry?.epoch!==epoch || !routes[entry.position]){resetHistory();return;}
    routes[position].scroll=$('contentScroll').scrollTop;
    for(const modal of document.querySelectorAll('dialog[open]'))modal.close();
    const direction=entry.position<position?-1:1;
    position=entry.position;editingSearch=false;
    const {place,scroll}=routes[position];
    if(tab!==place.tab)views[tab]={query:$('search').value,course:$('course').value,scroll:$('contentScroll').scrollTop};
    tab=place.tab;filter=place.filter;folder=place.folder;
    $('course').value=place.course;$('search').value=place.query;
    render();$('contentScroll').scrollTop=scroll;animateRows(direction);
});
history.scrollRestoration='manual';
document.addEventListener('keydown',e=>{
    if(!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || !['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    if(e.repeat)return;
    if(e.key==='ArrowLeft' && position>0)history.back();
    if(e.key==='ArrowRight' && position+1<routes.length)history.forward();
});
$('search').onblur=()=>{editingSearch=false;};
function manage(){
    const chosen=new Set(visibleCourses().map(c=>c.key));$('choices').replaceChildren();
    for(const c of state.courses){
        const label=el('label'),input=el('input');input.type='checkbox';input.value=c.key;input.checked=chosen.has(c.key);
        label.append(input,el('span',c.name));$('choices').append(label);
    }
    $('findCourse').value=''; updateChoices(); $('scope').showModal(); $('findCourse').focus();
}
function updateChoices(){
    const query=$('findCourse').value.trim().toLowerCase();
    for(const label of $('choices').children)label.hidden=!label.textContent.toLowerCase().includes(query);
    $('chosenCount').textContent='已选 '+$('choices').querySelectorAll(':checked').length+' 门';
}
$('findCourse').oninput=$('choices').onchange=updateChoices;
$('manage').onclick=manage;
for(const [id,value] of [['selectAll',true],['selectNone',false]]) $(id).onclick=()=>{
    for(const cb of $('choices').querySelectorAll('label:not([hidden]) input'))cb.checked=value;
    updateChoices();
};
$('cancel').onclick=()=>$('scope').close();
$('save').onclick=()=>{
    prefs.selected=[...$('choices').querySelectorAll(':checked')].map(cb=>cb.value);
    prefs.termAnchors=Object.fromEntries(prefs.selected.map(key=>[key,prefs.termAnchors?.[key]||Date.now()]));
    savePrefs();
    if(folder&&!prefs.selected.includes(folder.course))folder=null;
    $('scope').close();refreshCourses();
};
for(const key of Object.keys(titles))$(key).onclick=()=>navigate(key);
$('reset').onclick=resetFilters;$('search').oninput=()=>visit(render,true,true);
$('course').onchange=()=>visit(()=>{folder=null;render();});
$('sync').onclick=()=>sync();$('login').onclick=()=>call('login').catch(e=>notice(e.message));
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(needsRender)render();refreshTaskCountdowns();}});
window.addEventListener('focus',refreshTaskCountdowns);
setInterval(refreshTaskCountdowns,30000);
for(const key of [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',...Array.from({length:11},(_,i)=>'F'+(i+1))])
    $('shortcutKey').add(new Option(key,key));
$('shortcutMods').onchange=()=>{$('shortcutKey').disabled=!$('shortcutMods').value;};
const modes=['light','system','dark'],modeLabels=['浅色','跟随系统','深色'];
function applyTheme(){
    const index=$('theme').valueAsNumber,setting=modes[index];
    $('appearance').dataset.mode=setting;
    $('theme').setAttribute('aria-valuetext',modeLabels[index]);
    const dark=setting==='dark'||setting==='system'&&systemTheme.matches;
    document.documentElement.dataset.theme=dark?'dark':'light';
    if(bridge)call('theme',{value:dark?'dark':'light'}).catch(e=>notice(e.message));
}
const savedMode=modes.indexOf(localStorage.getItem('deskTheme'));
$('theme').value=savedMode<0?1:savedMode;
for(const [key,[name,description]] of deskStyles){
    const choice=button('',()=>{
        deskStyle=key;
        document.documentElement.dataset.style=key;
        localStorage.setItem('deskStyle',key);
        $('styles').close();
        render();
    },'styleChoice');
    choice.dataset.choice=key;
    const sample=el('span',null,'styleSample');
    sample.setAttribute('aria-hidden','true');
    for(let i=0;i<3;i++)sample.append(el('i'));
    choice.append(sample,el('strong',name),el('small',description));
    $('styleChoices').append(choice);
}
$('chooseStyle').onclick=()=>{
    for(const choice of $('styleChoices').children)choice.setAttribute('aria-pressed',String(choice.dataset.choice===deskStyle));
    $('styles').showModal();
    $('styleChoices').querySelector('[aria-pressed=true]').focus();
};
$('closeStyles').onclick=()=>$('styles').close();
$('theme').oninput=()=>{
    localStorage.setItem('deskTheme',modes[$('theme').valueAsNumber]);
    applyTheme();
};
let shellPrefs=null;
$('reminderGrid').replaceChildren();
for(const [key,,label] of reminderStages){
    const choice=el('label',null,'reminderChoice');
    if(key==='12h'||key==='2h')choice.dataset.urgent='true';
    const input=el('input');input.type='checkbox';input.value=key;input.setAttribute('aria-label','截止前 '+label+' 提醒');
    choice.append(el('span',label),input);$('reminderGrid').append(choice);
}
function refreshReminderControls(){
    const enabled=$('reminderEnabled').checked;
    $('reminderControls').setAttribute('aria-disabled',String(!enabled));
    for(const input of $('reminderControls').querySelectorAll('input'))input.disabled=!enabled;
}
function refreshNewReminderHelp(){
    const days=$('soonDays').valueAsNumber;
    $('reminderNewHelp').textContent=days>=1&&days<=90?'当同步发现距截止 '+days+' 天内的新作业时提醒':'同步发现的新作业已进入临近截止范围时提醒';
}
$('soonDays').addEventListener('input',refreshNewReminderHelp);
$('reminderEnabled').onchange=refreshReminderControls;
$('testReminder').onclick=async()=>{
    const test=$('testReminder');test.disabled=true;
    $('reminderStatus').textContent='正在发送测试通知…';
    try{
        if(await call('notifyReminder',{title:'课序 · 提醒测试',body:'Windows 作业截止提醒已准备就绪。'})!=='ok')throw Error('请使用新版课序发送系统通知。');
        $('reminderStatus').textContent='已发送，请检查 Windows 通知中心。';reminderError='';
    }catch(error){$('reminderStatus').textContent=error.message;}
    finally{test.disabled=false;}
};
const trayModeFor=prefs=>prefs.trayNever?'never':prefs.trayAlways?'always':'auto';
const paneButtons=[...document.querySelectorAll('.settingsNav button')];
let lastPane='updates',filePrefs,clearArmed=false,settingsVisit=0;
let fileLocation='',defaultFileLocation='';
function showFileLocation(path){
    fileLocation=path;
    $('cachePath').textContent=path;
    $('defaultCachePath').disabled=path===defaultFileLocation;
}
$('defaultCachePath').onclick=()=>showFileLocation(defaultFileLocation);
$('pickCachePath').onclick=async()=>{
    const file=$('pickCachePath'),visit=settingsVisit;
    file.disabled=true;
    try{
        const path=await call('pickCacheFolder',{current:fileLocation});
        if(path && visit===settingsVisit && $('options').open)showFileLocation(path);
    }catch(error){if(visit===settingsVisit)$('saveError').textContent=error.message;}
    finally{file.disabled=false;}
};
function fileClearCaption(){
    clearArmed=false;$('fileClear').textContent='清理临时文件';
}
function selectPane(id){
    lastPane=id;
    for(const b of paneButtons){
        const selected=b.dataset.pane===id;
        b.setAttribute('aria-pressed',String(selected));
        $('pane-'+b.dataset.pane).hidden=!selected;
    }
    $('settingsBody').scrollTop=0;
    fileClearCaption();
}
for(const b of paneButtons)b.onclick=()=>selectPane(b.dataset.pane);
function displayUsage(usage){
    const units=['B','KiB','MiB','GiB'];let n=usage.bytes,index=0;
    while(n>=1024 && index<units.length-1){n/=1024;index++;}
    $('cacheSize').textContent=n.toLocaleString('zh-CN',{maximumFractionDigits:1})+' '+units[index];
    $('cacheCount').textContent=usage.files+' 个临时文件';
    $('fileClear').disabled=!usage.files;
}
async function loadFileOptions(visit){
    filePrefs=null;$('fileOptions').disabled=$('fileClear').disabled=true;
    $('cachePath').textContent='—';
    $('cacheSize').textContent='—';$('cacheCount').textContent='';
    $('cacheMessage').textContent=bridge?'正在读取文件缓存…':'请在课序应用中查看文件缓存。';
    if(!bridge)return;
    try{
        const result=JSON.parse(await call('cacheSettings'));
        if(visit!==settingsVisit || !$('options').open)return;
        filePrefs=result.options;
        defaultFileLocation=result.defaultFolder;
        showFileLocation(result.currentFolder);
        filePrefs.folder=result.currentFolder;
        $('fileDays').value=filePrefs.days;$('fileLimit').value=filePrefs.limitMB;
        $('filePeriod').value=filePrefs.period;$('fileHistory').checked=filePrefs.history;
        $('fileOptions').disabled=false;displayUsage(result.usage);
        $('cacheMessage').textContent='默认应用保存到临时文件的修改也会随缓存清理。需要保留时请另存。';
    }catch(error){if(visit===settingsVisit)$('cacheMessage').textContent='无法读取临时文件信息。'+error.message;}
}
$('fileClear').onclick=async()=>{
    if(!clearArmed){
        clearArmed=true;$('fileClear').textContent='确认清理';
        $('cacheMessage').textContent='将清理可用的临时文件，包括其中的修改。正在使用和本次已交给其他应用的文件会保留。';
        return;
    }
    const visit=settingsVisit;
    fileClearCaption();$('fileClear').disabled=true;
    try{
        const result=JSON.parse(await call('clearCache'));
        if(visit!==settingsVisit)return;
        displayUsage(result.usage);
        $('cacheMessage').textContent='已清理 '+result.usage.removed+' 个文件。'+(result.usage.files?'当前仍保留 '+result.usage.files+' 个文件。':'');
    }catch(error){if(visit===settingsVisit){$('cacheMessage').textContent=error.message;$('fileClear').disabled=false;}}
};
$('startAtLogin').onchange=()=>{$('startHidden').disabled=!$('startAtLogin').checked;};
$('trayMode').onchange=()=>{
    $('trayModeHelp').textContent={auto:'工作台隐藏时显示图标',always:'工作台打开或隐藏时均显示图标',never:'后台运行时也不显示托盘图标'}[$('trayMode').value];
    $('closeToTrayHelp').textContent=$('trayMode').value==='never'?'重新打开课序或使用全局快捷键可恢复工作台；设置底部可彻底退出':'右键托盘图标或点击设置底部的「退出应用」可彻底退出';
};
$('settings').onclick=async()=>{
    $('saveError').textContent='';
    const combo=settings.shortcut.split('+');
    $('shortcutKey').value=combo.pop()||'K';$('shortcutMods').value=combo.join('+');$('shortcutMods').onchange();
    $('firstMonth').value=settings.firstMonth;$('secondMonth').value=settings.secondMonth;previewTerms();
    $('soonDays').value=settings.soonDays;$('minutes').value=settings.minutes;refreshNewReminderHelp();
    for(const key of ['manualRequests','autoRequests','filesHours','batchWidth'])$(key).value=settings[key];
    $('autoSync').checked=settings.autoSync;$('minutes').disabled=!settings.autoSync;
    $('reminderEnabled').checked=settings.reminders.enabled;
    for(const key of ['gradeUpdates','fileUpdates','windowsUpdates'])$(key).checked=!!settings[key];
    $('reminderNew').checked=settings.reminders.newSoon;
    for(const input of $('reminderGrid').querySelectorAll('input'))input.checked=!!settings.reminders[input.value];
    $('reminderStatus').textContent=reminderError||'截止节点仅每天首次启动检查；新增作业仍可在后台提醒。';
    refreshReminderControls();
    $('options').showModal();
    selectPane(lastPane);$('filePrefetch').checked=settings.filePrefetch!==false;
    loadFileOptions(++settingsVisit);
    $('settingsBody').scrollTop=0;
    shellPrefs=null;$('shellOptions').disabled=true;
    if(bridge){
        try{
            shellPrefs=JSON.parse(await call('shellPrefs'));
            if(!shellPrefs)return;
            $('startAtLogin').checked=shellPrefs.startup;$('trayMode').value=trayModeFor(shellPrefs);$('trayMode').onchange();
            $('startHidden').checked=!!shellPrefs.startHidden;$('startAtLogin').onchange();
            $('closeToTray').checked=shellPrefs.closeToTray;$('shellOptions').disabled=false;
        }catch(error){$('saveError').textContent=error.message;}
    }
};
for(const id of ['firstMonth','secondMonth']){
    for(let m=1;m<=12;m++)$(id).add(new Option(m+' 月',String(m)));
    $(id).onchange=previewTerms;
}
function previewTerms(){
    const a=Number($('firstMonth').value),b=Number($('secondMonth').value);
    $('secondMonth').setCustomValidity(a===b?'两个学期需要不同的起始月份。':'');
    const span=(s,next)=>{const end=next===1?12:next-1;return s+' 月至'+(end<s?'次年 ':' ')+end+' 月';};
    $('termPreview').textContent=a===b?'两个学期需要不同的起始月份。':'上半学期 '+span(a,b)+'　·　下半学期 '+span(b,a);
}
$('closeOptions').onclick=()=>$('options').close();
$('exitApp').onclick=async()=>{
    const exit=$('exitApp'),save=$('saveOptions'),label=exit.querySelector('span');
    if(exit.disabled||save.disabled)return;
    if(!bridge){$('saveError').textContent='请在课序桌面程序中退出应用。';return;}
    exit.disabled=save.disabled=true;label.textContent='正在退出…';$('saveError').textContent='';
    try{
        if(await call('exitApp')!=='ok')throw Error('当前运行的程序不支持退出按钮，请重新打开新版课序。');
    }catch(error){
        $('saveError').textContent=error.message;exit.disabled=save.disabled=false;label.textContent='退出应用';
    }
};
$('autoSync').onchange=()=>{$('minutes').disabled=!$('autoSync').checked;};
$('optionForm').addEventListener('invalid',e=>{
    const pane=e.target.closest('.settingsPane');if(pane)selectPane(pane.id.slice(5));
    const section=e.target.closest('details');
    if(section)section.open=true;
    const label=e.target.closest('label')?.querySelector('span')?.firstChild?.textContent||'设置项';
    $('saveError').textContent=label+'：'+e.target.validationMessage;
},true);
$('optionForm').addEventListener('input',()=>{$('saveError').textContent='';});
async function registerShortcut(shortcut){
    const applied=await call('hotkey',{value:shortcut});
    if(applied!==shortcut)throw Error('当前运行的程序未确认快捷键。请关闭旧工作台，用新版课序重新打开。');
}
$('optionForm').onsubmit=async e=>{
    e.preventDefault();
    const save=$('saveOptions');
    if(save.disabled)return;
    const mods=$('shortcutMods').value,shortcut=mods?mods+'+'+$('shortcutKey').value:'';
    const updated={shortcut,firstMonth:Number($('firstMonth').value),secondMonth:Number($('secondMonth').value),soonDays:Number($('soonDays').value),autoSync:$('autoSync').checked,minutes:$('minutes').disabled?settings.minutes:Number($('minutes').value)};
    updated.reminders={enabled:$('reminderEnabled').checked,newSoon:$('reminderNew').checked};
    for(const key of ['gradeUpdates','fileUpdates','windowsUpdates'])updated[key]=$(key).checked;
    updated.filePrefetch=$('filePrefetch').checked;
    for(const input of $('reminderGrid').querySelectorAll('input'))updated.reminders[input.value]=input.checked;
    for(const key of ['manualRequests','autoRequests','filesHours','batchWidth'])updated[key]=Number($(key).value);
    save.disabled=true;save.textContent='保存中…';$('saveError').textContent='';
    try{
        if(bridge && shortcut!==settings.shortcut)await registerShortcut(shortcut);
        if(shellPrefs && ($('startAtLogin').checked!==shellPrefs.startup || $('startHidden').checked!==!!shellPrefs.startHidden || $('trayMode').value!==trayModeFor(shellPrefs) || $('closeToTray').checked!==shellPrefs.closeToTray)){
            const result=await call('saveShellPrefs',{startup:String($('startAtLogin').checked),startHidden:String($('startHidden').checked),always:String($('trayMode').value==='always'),never:String($('trayMode').value==='never'),closeHidden:String($('closeToTray').checked)});
            if(result!=='ok')throw Error('当前程序未确认 Windows 和托盘设置。');
        }
        if(filePrefs){
            const next={folder:fileLocation,days:Number($('fileDays').value),limitMB:Number($('fileLimit').value),period:$('filePeriod').value,history:$('fileHistory').checked};
            if(Object.keys(next).some(key=>next[key]!==filePrefs[key])){
                if(await call('saveCacheSettings',{value:JSON.stringify(next)})!=='ok')throw Error('文件缓存设置未保存。');
                filePrefs=next;
            }
        }
        localStorage.setItem('deskSettings',JSON.stringify(updated));settings=updated;
        $('options').close();scheduleSync();render();requestReminders();notice('设置已保存');
    }catch(error){
        $('saveError').textContent=error.message;
    }finally{
        save.disabled=false;save.textContent='保存设置';
    }
};
systemTheme.addEventListener('change',applyTheme);applyTheme();
(async()=>{
    const recent=localStorage.getItem('recent');
    try{restore(recent);}
    catch(error){
        uid=recent||'';prefs={};state={courses:[],issues:[],time:0};
        refreshCourses();resetHistory();notice('本地缓存暂时无法读取，正在重新同步。');
    }
    if(!bridge)return;
    // Report local UI readiness before remote course/account requests. Windows
    // can reveal the workbench immediately even if the network is still starting.
    bridge.postMessage({id:String(++sequence),action:'deskReady'});
    const registration=registerShortcut(settings.shortcut).catch(e=>e.message);
    startupStageCheck=await call('claimStartupReminder').then(value=>value==='yes').catch(()=>false);
    await sync(false,true);
    const error=await registration;
    if(error)notice(error);
})();

