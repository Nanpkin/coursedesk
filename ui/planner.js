// The calendar uses the same date boundary as the course service and the reminder list.
const personalCourse={key:'personal-todos',name:'个人待办'};
const dayLength=86400000;
const dayKey=time=>new Date(time+8*3600000).toISOString().slice(0,10);
const dayTime=key=>Date.parse(key+'T00:00:00+08:00');
let selectedDay=dayKey(Date.now()),editingTodo=null;

function personalList(){return Array.isArray(prefs.todos)?prefs.todos:[];}
function makeTaskList(courses,includePersonal){
    const hidden=new Set(prefs.hiddenTasks||[]);
    const entries=courses.flatMap(c=>(c.tasks||[]).filter(t=>!hidden.has(taskKey(c,t))).map(t=>{
        const task=semesterDeadline(t,prefs.termAnchors?.[c.key],settings.firstMonth,settings.secondMonth);
        return {...task,c,key:taskKey(c,t)};
    }));
    if(includePersonal)for(const t of personalList()){
        entries.push({...t,personal:true,c:personalCourse,key:'personal:'+t.id});
    }
    return entries;
}
function showTodo(item,day){
    editingTodo={id:item?.id,account:uid};
    $('todoHeading').textContent=item?'个人待办':'添加待办';
    $('todoName').value=item?.name||'';
    $('todoName').setCustomValidity('');
    $('todoDue').value=item?.due?new Date(item.due+8*3600000).toISOString().slice(0,16):day?day+'T17:00':'';
    $('todoAlert').value=item?.alert||'auto';
    $('todoNote').value=item?.note||'';
    $('removeTodo').hidden=$('finishTodo').hidden=!item;
    $('finishTodo').textContent=item&&item.status==='已完成'?'标为未完成':'标记完成';
    updateDeadlineInput();
    $('todoEditor').showModal();
    $('todoName').focus();
}
function updateDeadlineInput(){
    const empty=!$('todoDue').value;
    $('todoAlert').disabled=empty;
    $('todoHint').textContent=empty?'可先保存，选定截止时间后即可在日历中显示并提醒。':
        !settings.reminders.enabled?'当前已关闭待办提醒，可在设置中开启。':'课序运行或在后台驻留时，通过系统通知提醒。';
}
function newDay(value,months){
    const date=new Date(value+'T12:00:00Z'),day=date.getUTCDate();
    date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
    const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
    date.setUTCDate(Math.min(day,last));
    return date.toISOString().slice(0,10);
}
let calendarMode=localStorage.getItem('calendarMode')==='agenda'?'agenda':'month';
const weekdayNames=['周日','周一','周二','周三','周四','周五','周六'];
function weekdayOf(day){return weekdayNames[new Date(day+'T12:00:00Z').getUTCDay()];}
function calendarTime(item){
    if(!item.due)return '待定';
    if(/^\d{4}-\d{2}-\d{2}$/.test(item.label||''))return '当日';
    return (item.semesterEstimate||countdownOnly(item)?'约 ':'')+displayTime(item.due).slice(11);
}
function calendarEvent(item,compact){
    const entry=button('',()=>{if($('daySheet').open)$('daySheet').close();showDetail(item);},compact?'calChip':'calEntry');
    const finished=done(item.status);
    entry.dataset.kind=finished?'done':item.personal?'personal':'course';
    const time=calendarTime(item);
    entry.title=[time,item.name,item.c.name,item.status].join(' · ');
    entry.setAttribute('aria-label',entry.title);
    entry.append(el('time',time),el('span',item.name,'calEventName'));
    if(!compact)entry.append(el('small',item.c.name+' · '+item.status));
    return entry;
}
function showCalendar(items){
    const byDay=new Map(),today=dayKey(Date.now()),month=selectedDay.slice(0,7);
    for(const item of items){
        const key=item.due?dayKey(item.due):'';
        if(!byDay.has(key))byDay.set(key,[]);
        byDay.get(key).push(item);
    }
    for(const list of byDay.values())list.sort((a,b)=>a.due-b.due||a.name.localeCompare(b.name,'zh'));
    const monthDays=[...byDay.keys()].filter(day=>day.startsWith(month)).sort();
    const monthTotal=monthDays.reduce((n,day)=>n+byDay.get(day).length,0);
    const root=$('rows'),bar=el('div',null,'calToolbar'),heading=el('div',null,'calHeading');
    const title=el('label',null,'calMonth');
    title.append(el('span',month.slice(0,4)+' 年','calYear'),el('strong',Number(month.slice(5))+' 月'),el('span','⌄','calCaret'));
    const picker=el('input');picker.type='month';picker.value=month;picker.setAttribute('aria-label','跳转到月份');
    picker.onclick=()=>{try{picker.showPicker();}catch{}};
    picker.onchange=()=>{if(/^\d{4}-\d{2}$/.test(picker.value))go(picker.value+'-01','.calMonth input');};
    title.append(picker);
    heading.append(title,el('small',monthTotal+' 项截止','monthCount'));
    const controls=el('div',null,'calActions'),switcher=el('div',null,'calSwitch');
    switcher.setAttribute('role','group');switcher.setAttribute('aria-label','日历视图');
    for(const [mode,label] of [['month','月历'],['agenda','日程']]){
        const b=button(label,()=>{
            calendarMode=mode;localStorage.setItem('calendarMode',mode);
            go(selectedDay,'[data-mode="'+mode+'"]');
        });
        b.dataset.mode=mode;b.setAttribute('aria-pressed',String(mode===calendarMode));switcher.append(b);
    }
    function go(day,selector){
        selectedDay=day;render();
        if(selector)root.querySelector(selector)?.focus({preventScroll:true});
    }
    function shift(amount){
        go(newDay(selectedDay,amount),amount<0?'.calPrevious':'.calNext');
    }
    const prev=button('‹',()=>shift(-1),'calPrevious'),next=button('›',()=>shift(1),'calNext');
    prev.setAttribute('aria-label','上个月');next.setAttribute('aria-label','下个月');
    const nav=el('div',null,'calNav');nav.append(prev,button('今天',()=>go(today,'.calNav button:nth-child(2)')),next);
    controls.append(switcher,nav);bar.append(heading,controls);root.append(bar);
    function openDay(key){
        go(key,'[data-day="'+key+'"]');
        dayContents(key);
        $('daySheet').showModal();
    }
    function dayContents(key){
        const entries=byDay.get(key)||[];
        $('daySheetTitle').textContent=Number(key.slice(5,7))+' 月 '+Number(key.slice(8))+' 日';
        $('daySheetMeta').textContent=key.slice(0,4)+' 年 · '+weekdayOf(key)+' · '+entries.length+' 项待办';
        const list=$('daySheetItems');list.replaceChildren();
        for(const item of entries)list.append(calendarEvent(item,false));
        if(!entries.length)list.append(el('p','这一天没有截止的待办。','calEmpty'));
        $('daySheetAdd').onclick=()=>{$('daySheet').close();showTodo(null,key);};
    }
    if($('daySheet').open)dayContents(selectedDay);
    if(calendarMode==='month'){
        const grid=el('div',null,'calGrid');
        for(const day of ['周一','周二','周三','周四','周五','周六','周日'])grid.append(el('div',day,'calWeekday'));
        const first=month+'-01',start=dayTime(first);
        const offset=(new Date(first+'T12:00:00Z').getUTCDay()+6)%7;
        const cells=Math.ceil((offset+(dayTime(newDay(first,1))-start)/dayLength)/7)*7;
        grid.style.setProperty('--weeks',String(cells/7));
        for(let i=0;i<cells;i++){
            const day=dayKey(start+(i-offset)*dayLength),entries=byDay.get(day)||[];
            const cell=el('div',null,'calCell');
            cell.classList.toggle('calOutside',!day.startsWith(month));
            cell.classList.toggle('calSelected',day===selectedDay);
            const hit=button('',()=>openDay(day),'calDay');
            hit.dataset.day=day;hit.tabIndex=day===selectedDay?0:-1;
            hit.setAttribute('aria-pressed',String(day===selectedDay));
            hit.setAttribute('aria-label',day+' '+weekdayOf(day)+'，'+entries.length+' 项待办');
            if(day===today)hit.setAttribute('aria-current','date');
            hit.append(el('span',Number(day.slice(8)),'calNumeral'));
            if(entries.length)hit.append(el('small',entries.length,'calDayCount'));
            hit.onkeydown=e=>{
                const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];
                if(!delta||e.altKey)return;
                e.preventDefault();const target=dayKey(dayTime(day)+delta*dayLength);go(target,'[data-day="'+target+'"]');
            };
            cell.append(hit);
            for(const item of entries.slice(0,2))cell.append(calendarEvent(item,true));
            if(entries.length>2)cell.append(button('还有 '+(entries.length-2)+' 项',()=>openDay(day),'calMore'));
            grid.append(cell);
        }
        root.append(grid);
    }else{
        const list=el('div',null,'calAgenda');
        for(const day of monthDays){
            const group=el('section',null,'calGroup'),date=el('div',null,'calDateBlock');
            date.append(el('strong',Number(day.slice(8))),el('small',day===today?'今天':weekdayOf(day)));
            const events=el('div',null,'calEvents');
            for(const item of byDay.get(day))events.append(calendarEvent(item,false));
            group.append(date,events);list.append(group);
        }
        if(!monthDays.length){
            list.append(el('p','这个月没有符合当前筛选的截止事项。','calEmpty'));
            const later=[...byDay.keys()].filter(key=>key>month+'-31').sort()[0];
            if(later)list.append(button('查看下一项截止事项',()=>go(later,'.calSwitch [aria-pressed=true]')));
        }
        root.append(list);
    }
    const undated=byDay.get('')||[];
    if(undated.length){
        const group=el('details',null,'calUndated');group.append(el('summary','未定截止时间 · '+undated.length));
        for(const item of undated)group.append(calendarEvent(item,false));
        root.append(group);
    }
}
