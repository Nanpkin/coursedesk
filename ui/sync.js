const courseApi = 'https://mooc1-api.chaoxing.com/mycourse/backclazzdata?rss=1&view=json';
const mooc = 'https://mooc1.chaoxing.com';
const materialsApi = 'https://mooc2-ans.chaoxing.com/mooc2-ans/coursedata/stu-datalist';
const urlFor = (base, params) => base + '?' + new URLSearchParams(params);
const lower = c => ({courseid:c.courseId, clazzid:c.classId, cpi:c.cpi});
const upper = c => ({courseId:c.courseId, classId:c.classId, cpi:c.cpi, ut:'s'});
const courseUrl = c => urlFor(mooc+'/visit/stucoursemiddle',{...lower(c),ismooc2:1,v:2});
const downloadUrl = (c,f) => urlFor(mooc+'/coursedata/downloadData',{...upper(c),dataId:f.id});
const numericGradeStatus=s=>/^\s*\d+(?:\.\d+)?\s*分(?:\s*\/\s*\d+(?:\.\d+)?\s*分?)?\s*$/.test(s||'');
const done = s => !/未交|未提交|未完成|退回|重做/.test(s||'') && (/已交|已提交|批[阅閱改]|已完成|[待已未][评評][分阅閱]|待互[评評]|已互[评評]|[待已未]批|已评改|已評改|成绩未公布|成績未公佈|成绩未发布/.test(s||'')||numericGradeStatus(s));
const scoreVersion=3;
const awaitingGrade=s=>/待批[阅閱改]|未批[阅閱改]|批[阅閱改]中|待[评評][分阅閱改]|未[评評][分阅閱改]|待互[评評]|待教师批|待老师批|[待未]批改|已提交待/.test(s||'');
const hiddenGrade=s=>/(?:成绩|成績|分数|分數|得分)\s*(?:尚未|暂未|暫未|未|待)(?:公[布佈]|发布|發佈)|(?:成绩|成績|分数|分數|得分)\s*(?:暂不可见|暫不可見|已隐藏|已隱藏|不可见|不可見)|(?:未公布|未发布|[不未]显示)(?:成绩|成績|分数|分數)|^\s*(?:暂未公布|未公[布佈]|待公布|待发布)\s*$/.test(s||'');
const reviewedGrade=s=>/已完成|已批[阅閱改]|已[评評][分阅閱改]|已互[评評]|批阅完成|批改完成|评分完成|已出成绩/.test(s||'')||numericGradeStatus(s);
function scoreText(value){
    const text=String(value??'').normalize('NFKC').replace(/：/g,':').trim();
    const match=text.match(/^(\d+(?:\.\d+)?)\s*分?(?:\s*\/\s*(\d+(?:\.\d+)?)\s*分?)?$/);
    if(!match)return null;
    const earned=Number(match[1]),total=match[2]==null?null:Number(match[2]);
    return Number.isFinite(earned)&& (total==null||Number.isFinite(total))?{earned,total}:null;
}
function gradeStatus(task){
    if(!done(task.status))return {type:'other',label:task.status||'状态未知'};
    if(awaitingGrade(task.status))return {type:'pending',label:'待批阅'};
    if(hiddenGrade(task.status))return {type:'unpublished',label:'成绩未公布'};
    if(task.gradeState==='pending')return {type:'pending',label:'待批阅'};
    if(task.gradeState==='unpublished')return {type:'unpublished',label:'成绩未公布'};
    if(task.scoreVersion===scoreVersion && Number.isFinite(task.earnedScore))return {type:'graded',label:String(task.earnedScore)+(Number.isFinite(task.totalScore)?' / '+task.totalScore:'')+' 分'};
    return reviewedGrade(task.status)||task.gradeState==='graded'?{type:'reviewed',label:'已批阅 · 分数未读取'}:{type:'pending',label:'待批阅'};
}
function uniqueScore(values){
    const numbers=[...new Set(values.filter(Number.isFinite))];
    return numbers.length===1?numbers[0]:null;
}
// Chaoxing's entire reviewed-work document is #fanyaMarking.fanyaMarking.TiMu.
// It contains the authoritative .detailsHead, so only exclude actual question
// containers, not this document-level wrapper.
const scoreQuestionScope='.mark_item,.mark_table,.question,.TiMu:not(#fanyaMarking):not(.fanyaMarking),.question_item,.questionItem,.question_list,.questionList,.question-body,.answerList,.answerDetail,.topic-item,.topicItem,.questionLi,.questionWrap';
const scoreMetaScope='.detailsHead,.infoHead,.workResult,.work_result,.resultInfo,.resultBox,.scoreInfo,.gradeInfo,.markHead,.mark_head,.workInfo,.workScore,.work_score,.resultTop,.scoreSummary,.resultSummary,.scorePanel,.gradePanel,.markResult,.mark_result,.overallScore,.examResult,.examScore';
const totalPattern=/^(?:(?:作业|作業|试卷|試卷|卷面|本次|本作业)\s*)?(?:满分|滿分|总分|總分|总分值|總分值)\s*[:：]?\s*$/;
const earnedPattern=/^(?:(?:我的|实际|實際|本次|最终|最終|作业|作業|学生|學生|本作业|教师评定|老师评定)\s*)?(?:得分|成绩|成績|评分|評分)\s*[:：]?\s*$/;
function scoreLabeledFields(scope,{allowGeneric=true}={}){
    const totals=[],earned=[];
    const nodes=[scope,...scope.querySelectorAll('span,p,li,dt,dd,label,div,strong,b,em,td,th')];
    for(const node of nodes){
        if(node.closest(scoreQuestionScope)||node.closest('[hidden],[aria-hidden="true"]'))continue;
        if(node.querySelector('p,li,dt,dd,div,td,th'))continue;
        // Separate inline nodes to avoid joining independent marks into "150".
        const text=[...node.childNodes].map(n=>n.textContent.trim()).join(' ').normalize('NFKC').trim();
        if(!text||text.length>90)continue;
        // Both "我的得分：85" and label/value siblings are used on result pages.
        const match=text.match(/^(.*?)(\d+(?:\.\d+)?\s*分?(?:\s*\/\s*\d+(?:\.\d+)?\s*分?)?)$/);
        let label=match?match[1].trim():text, value=match?scoreText(match[2]):null;
        if(!value && (totalPattern.test(label)||earnedPattern.test(label))){
            const adjacent=node.nextElementSibling;
            if(adjacent && !adjacent.closest(scoreQuestionScope))value=scoreText(adjacent.textContent);
        }
        if(!value)continue;
        if(totalPattern.test(label) && value.total==null)totals.push(value.earned);
        if(earnedPattern.test(label) && (allowGeneric||/我的|实际|實際|最终|最終|作业|作業|本次|学生|學生/.test(label))){
            earned.push(value.earned);
            if(value.total!=null)totals.push(value.total);
        }
    }
    return {totals,earned};
}
function parseScores(scope,task,{list=false}={}){
    const status=task.status||'';
    // Explicit submission state wins over placeholders, including a numeric 0.
    const submitted=done(status),pending=awaitingGrade(status),unpublished=hiddenGrade(status);
    const relevant=list?[scope]:[...scope.querySelectorAll(scoreMetaScope)].filter(n=>!n.closest(scoreQuestionScope));
    const areas=relevant.length?relevant:[scope];
    const totals=[],explicit=[],visible=[];
    let scoreEvidence=false;
    let state=pending?'pending':unpublished?'unpublished':reviewedGrade(status)?'graded':'unknown';
    for(const area of areas){
        const fields=scoreLabeledFields(area,{allowGeneric:list||relevant.length>0});
        totals.push(...fields.totals);explicit.push(...fields.earned);
        if(fields.totals.length||fields.earned.length)scoreEvidence=true;
        const summary=area.textContent.normalize('NFKC').trim();
        if((list||relevant.length)&&!pending&&!unpublished){
            const stateText=list?(area.querySelector('.status')?.textContent||status):summary;
            if(awaitingGrade(stateText)){state='pending';scoreEvidence=true;}
            else if(hiddenGrade(stateText)&&state!=='pending'){state='unpublished';scoreEvidence=true;}
            else if(state==='unknown'&&reviewedGrade(stateText))state='graded';
        }
        const scoreSelector=list?'.score,.workScore,.grade,.resultNum,.scoreNum,.gradeNum,.status':'.resultNum,.scoreNum,.gradeNum,.workScore,.resultScore,.myScore,.work_score,.overallScore,[data-role="earned-score"]'+(relevant.length?',.score,.grade':'');
        for(const node of [...(area.matches(scoreSelector)?[area]:[]),...area.querySelectorAll(scoreSelector)]){
            if(node.closest(scoreQuestionScope)||node.closest('[hidden],[aria-hidden="true"]'))continue;
            const raw=node.textContent.normalize('NFKC').trim();
            // A status cell may contain "已批阅 95分", but arbitrary text is never a score.
            const statusValue=list&&node.matches('.status')?raw.match(/^(?:已批[阅閱改]|已[评評]分)\s*[:：]?\s*(\d+(?:\.\d+)?\s*分?(?:\s*\/\s*\d+(?:\.\d+)?\s*分?)?)$/)?.[1]||raw.match(/^(?:已完成|已提交|已交)\s*[:：]?\s*(\d+(?:\.\d+)?\s*分(?:\s*\/\s*\d+(?:\.\d+)?\s*分?)?)$/)?.[1]:null;
            const value=scoreText(statusValue||raw);
            if(!value)continue;
            scoreEvidence=true;
            const prev=node.previousElementSibling?.textContent.trim()||'';
            const next=node.nextElementSibling;
            const followingLabel=next&&!scoreText(next.nextElementSibling?.textContent)?next.textContent.trim():'';
            const parentLabel=[...node.parentElement.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();
            const context=parentLabel+' '+(node.getAttribute('title')||'')+' '+(node.getAttribute('aria-label')||'');
            if(totalPattern.test(prev)||totalPattern.test(parentLabel)||totalPattern.test(followingLabel)||/满分|滿分|总分|總分|正确|正確|答对|答對|错误|錯誤|题数|題數|排名|用时|用時|正确率/.test(context)||/^(?:正确|正確|答对|答對|错误|錯誤|题数|題數|排名|用时|用時|正确率)\s*[:：]?\s*$/.test(prev)){
                if((totalPattern.test(prev)||totalPattern.test(parentLabel)||totalPattern.test(followingLabel))&&value.total==null)totals.push(value.earned);
                continue;
            }
            // A bare number in generic markup is not evidence of a published mark.
            // A named score field with a unit, a ratio, or an explicitly reviewed status is.
            if(!/分/.test(raw)&&value.total==null&&state!=='graded'&&!earnedPattern.test(prev)&&!earnedPattern.test(parentLabel)&&!node.matches('.myScore,[data-role="earned-score"]')&&!(list&&submitted&&node.matches('.score,.grade,.workScore')))continue;
            visible.push(value.earned);if(value.total!=null)totals.push(value.total);
        }
    }
    let totalScore=uniqueScore(totals),earnedScore=uniqueScore(explicit.length?explicit:visible);
    let authoritative=false;
    if(!list){
        // Observed on actual completed work: the final grade may differ from
        // the current attempt. The final grade, not the per-attempt one, wins.
        const finalScores=[],attemptScores=[],standardScores=[];
        const parseSummary=(node,pattern)=>{
            if(node.closest(scoreQuestionScope)||node.closest('[hidden],[aria-hidden="true"]'))return null;
            return scoreText(node.textContent.normalize('NFKC').trim().replace(pattern,''));
        };
        for(const head of scope.querySelectorAll('.detailsHead')){
            if(head.closest(scoreQuestionScope))continue;
            for(const n of head.querySelectorAll('.Finalresult')){
                const v=parseSummary(n,/^(?:最终|最終)\s*(?:成绩|成績|得分)\s*[:：]?\s*/);
                if(v)finalScores.push(v.earned);
            }
            for(const n of head.querySelectorAll('.resultNum')){
                const v=parseSummary(n,/^(?:实际|我的|作业)?\s*(?:成绩|成績|得分)\s*[:：]?\s*/);
                if(v)standardScores.push(v.earned);
            }
            for(const n of head.querySelectorAll('.achievement')){
                const v=parseSummary(n,/^本次\s*(?:成绩|成績|得分)\s*[:：]?\s*/);
                if(v)attemptScores.push(v.earned);
            }
        }
        const preferred=finalScores.length?finalScores:standardScores.length?standardScores:attemptScores;
        if(preferred.length){
            const precise=uniqueScore(preferred);
            // Explicit final grade has priority; otherwise preserve explicit labeled
            // personal marks and use the real header's result number as fallback.
            if(finalScores.length || earnedScore==null || !explicit.length){
                earnedScore=precise;authoritative=precise!=null&&finalScores.length>0;
            }else if(precise===earnedScore&&finalScores.length)authoritative=true;
            scoreEvidence=true;
        }
    }
    if(earnedScore===0&&status&&state!=='graded'&&!explicit.length)earnedScore=null;
    if(status && !submitted)earnedScore=null;
    if(state==='pending'||state==='unpublished')earnedScore=null;
    // A contradictory maximum is not a reliable result; don't publish an invented mark.
    if(totalScore!=null&&earnedScore!=null&&earnedScore>totalScore)earnedScore=null;
    if(earnedScore!=null)state='graded';
    return {totalScore,earnedScore,gradeState:state,scoreVersion,scoreSource:list?'list':'detail',scoreEvidence,
        scoreConfidence:earnedScore==null?0:authoritative?4:explicit.length?3:list?2:1};
}
function courses(raw) {
    let data;
    try { data = JSON.parse(raw); } catch { throw Error('超星返回的课程数据无法读取，请稍后重试。'); }
    if (!Array.isArray(data?.channelList) || data.result === 0 || data.status === false) throw Error('超星未返回课程列表，请稍后重试。');
    const result = new Map();
    for (const row of data.channelList) {
        const content = row.content || {};
        const item = content.course?.data?.[0];
        if (!item && !content.clazz?.data?.length) {
            if (content.course || row.cpi) throw Error('有课程的格式尚未识别，已保留上次结果。');
            continue;
        }
        for (const group of item ? [content] : content.clazz.data) {
            const course = item || content;
            const classId = group.id || row.key, courseId = course.id;
            if (!courseId || !classId) throw Error('课程编号缺失，请稍后重试。');
            const key = courseId + '/' + classId;
            result.set(key,{key,courseId,classId,cpi:content.cpi || row.cpi || group.cpi || '',name:course.name || '未命名课程'});
        }
    }
    return [...result.values()];
}
const docOf = raw => new DOMParser().parseFromString(raw,'text/html');
const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };
function taskLink(value,base) {
    if (/^https?%3a|^%2f/i.test(value)) value = decode(value);
    try {
        const u = new URL(value,base);
        if (!value || !/^https?:$/.test(u.protocol) || !u.hostname.endsWith('.chaoxing.com')) return '';
        u.protocol='https:'; return u.href;
    } catch { return ''; }
}
function displayTime(due) {
    const s=new Date(due+8*3600000).toISOString();
    return s.slice(0,10)+' '+s.slice(11,16);
}
function taskKey(course,task) {
    const url=new URL(task.url||courseUrl(course),mooc);
    const id=url.searchParams.get('workId')||url.searchParams.get('workid')||url.searchParams.get('id');
    return JSON.stringify([course.key,id?'id':'name',id||task.name]);
}
function exactTime(value) {
    const s=String(value||'').trim();
    if(/^\d{10}$|^\d{13}$/.test(s)){
        const due=Number(s)*(s.length===10?1000:1);
        if(due>=Date.UTC(2000,0,1)&&due<Date.UTC(2200,0,1))return {due,label:displayTime(due)};
    }
    if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)){
        const due=Date.parse(s);
        if(Number.isFinite(due))return {due,label:displayTime(due)};
    }
    if(/\d{4}\s*[-年/.]/.test(s))return deadline(s);
    return {due:0,label:''};
}
function countdownOnly(task) {
    return /^(?:约|同步时剩余)/.test(task.label||'');
}
function taskCategory(it,now,soonDays){
    if(done(it.status)) return 'submitted';
    if(/未开始|未開始/.test(it.status)) return 'upcoming';
    if(it.due && it.due<=now || /已截止|已结束/.test(it.status)) return 'expired';
    if(/重做|退回/.test(it.status)) return 'redo';
    if(!it.due)return 'undated';
    return it.due<=now+soonDays*864e5?'soon':'dated';
}
function pendingCategory(group){
    return ['redo','soon','dated','undated'].includes(group);
}
function reuseDeadline(task,previous) {
    if(!task.yearUnknown || task.due || !previous?.due || previous.estimated || previous.yearUnknown || countdownOnly(previous))return;
    const stamp=displayTime(previous.due);
    const candidate=deadline(stamp.slice(0,4)+'-'+task.label);
    if(candidate.due && displayTime(candidate.due)===stamp)
        Object.assign(task,{due:previous.due,label:previous.label,yearUnknown:false});
}
function parseCalendarDate(match,year) {
    const [, ,month,day,hour,minute,second]=match;
    const midnight=Date.UTC(year,Number(month)-1,Number(day));
    const date=new Date(midnight);
    if(date.getUTCFullYear()!==year || date.getUTCMonth()!==Number(month)-1 || date.getUTCDate()!==Number(day)) return 0;
    if(Number(hour)>23 || Number(minute)>59 || Number(second)>59) return 0;
    // A date-only deadline stays in that day's group until the calendar day ends in China.
    return midnight-8*3600000+(hour==null?86400000-1:((Number(hour)*60+Number(minute))*60+Number(second||0))*1000);
}
function deadline(value) {
    const unknown={due:0,label:''};
    const text=String(value||'').replace(/：/g,':').trim();
    const times=[...text.matchAll(/(?<!\d)(?:(\d{4})\s*[-年/.]\s*)?(\d{1,2})\s*[-月/.]\s*(\d{1,2})(?:日|号)?(?:[T\s]*(\d{1,2}):(\d{2})(?::(\d{2}))?)?(?!\d)/g)];
    let end=times.at(-1);
    if(times.length===1 && /开始|開始|发布|發佈/.test(text) && !/截止|结束|結束/.test(text)) return unknown;
    // Some detail pages print the date once and shorten the end of the time range.
    const shortEnd=times.length===1 && end?.[4]!=null && text.slice(end.index+end[0].length).match(/^\s*(?:至|到|[-~～–—])\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/);
    if(shortEnd){
        const original=end;
        end=[original[0].replace(/\d{1,2}:\d{2}(?::\d{2})?$/,shortEnd[1]+':'+shortEnd[2]+(shortEnd[3]?':'+shortEnd[3]:'')),original[1],original[2],original[3],shortEnd[1],shortEnd[2],shortEnd[3]];
    }
    let year=Number(end?.[1]);
    if(end && !year && times.length===2 && times[0][1]) {
        const start=times[0];
        const join=text.slice(start.index+start[0].length,end.index);
        if(/^\s*(?:至|到|[-~～–—])\s*$/.test(join)) {
            year=Number(start[1]);
            if(Number(end[2])*32+Number(end[3])<Number(start[2])*32+Number(start[3])) year++;
        }
    }
    if(end && year) {
        const due=parseCalendarDate(end,year);
        if(!due) return unknown;
        return {due,label:end[4]==null?displayTime(due).slice(0,10):displayTime(due)};
    }
    if(end && parseCalendarDate(end,2000)) return {due:0,label:end[0].trim(),yearUnknown:true};
    const remaining=text.match(/剩[余餘]\s*[:：]?\s*((?:\d+\s*(?:天|小时|小時|分钟|分鐘|秒)\s*)+)/);
    if(remaining) {
        const parts=[...remaining[1].matchAll(/(\d+)\s*(天|小时|小時|分钟|分鐘|秒)/g)];
        const milliseconds=parts.reduce((sum,[,n,unit])=>sum+Number(n)*(unit==='天'?86400000:unit[0]==='小'?3600000:unit==='秒'?1000:60000),0);
        const due=Date.now()+milliseconds;
        const precision=parts.reduce((small,[,,unit])=>Math.min(small,unit==='天'?86400000:unit[0]==='小'?3600000:unit==='秒'?1000:60000),86400000);
        return {due,label:'同步时剩余 '+remaining[1].trim(),countdownPrecision:precision};
    }
    return unknown;
}
function normalizeCachedTask(task) {
    if(task.scoreVersion!==scoreVersion){
        // Scores produced by older parsers were not reliably distinguished from
        // the maximum or a pending placeholder. Re-read instead of displaying them.
        const {earnedScore,totalScore,gradeState,scoreSource,scoreCheckedAt,scoreConfidence,scoreEvidence,...rest}=task;
        task=rest;
    }
    if(awaitingGrade(task.status)||hiddenGrade(task.status)||!done(task.status)){
        const {earnedScore,...rest}=task;task=rest;
    }
    if(task.estimated) {
        const {estimated,...rest}=task;
        return {...rest,...deadline(task.label)};
    }
    if(task.due && /^约\s*\d{1,2}\//.test(task.label||'')) return {...task,label:'约 '+displayTime(task.due)};
    return task;
}
// Calendar convention for explicitly selected courses, in the platform's UTC+8 zone.
// Keep the original record intact so a later, authoritative year always wins.
function semesterDeadline(task,anchor,first=3,second=9){
    if(task.due || !task.yearUnknown || !anchor)return task;
    const ref=new Date(anchor+8*3600000),month=ref.getUTCMonth()+1;
    const target=Number(task.label.match(/^\s*(\d{1,2})[-月/.]/)?.[1]);
    if(!target)return task;
    const offset=(m,start)=>(m-start+12)%12;
    const startFor=m=>offset(m,first)<offset(second,first)?first:second;
    const start=startFor(month);
    if(start!==startFor(target))return task;
    const year=ref.getUTCFullYear()-Number(month<start)+Number(target<start);
    const guessed=deadline(year+'-'+task.label);
    return guessed.due?{...task,...guessed,yearUnknown:false,semesterEstimate:true}:task;
}
function elementDeadline(element) {
    if(!element) return deadline('');
    // In a range the first annotated <em> is the start, the last one is the deadline.
    const last=element.lastElementChild;
    const visible=deadline(element.textContent);
    const row=element.closest('li[data]');
    const segments=element.textContent.split(/至|到|[~～]/);
    const lastText=last?.textContent.trim();
    const endNode=segments.length>1&&lastText&&segments[0].includes(lastText)&&!segments.at(-1).includes(lastText)?null:last;
    for(const node of [element,endNode,row].filter(Boolean)){
        for(const key of ['data-endtime','data-end-time','data-deadline','data-work-end-time']){
            const found=exactTime(node.getAttribute(key));
            if(found.due)return {...found,sourceExact:true};
        }
    }
    for(const node of [element,endNode].filter(Boolean)) {
        const source=node.getAttribute('datetime') || node.getAttribute('title');
        if(source && /\d{4}[-年/.]/.test(source)) {
            const time=exactTime(source);
            if(time.due){
                if(!visible.yearUnknown){
                    if(/^\d{4}-\d{2}-\d{2}$/.test(time.label) && visible.due && !countdownOnly(visible) && !/^\d{4}-\d{2}-\d{2}$/.test(visible.label))return visible;
                    if(!visible.due || countdownOnly(visible) || displayTime(visible.due).slice(0,10)===displayTime(time.due).slice(0,10))return {...time,sourceExact:true};
                    return visible;
                }
                const candidate={...visible};
                reuseDeadline(candidate,time);
                if(candidate.due)return {...candidate,sourceExact:true};
                const inferred=deadline(displayTime(time.due).slice(0,4)+'-'+visible.label);
                if(inferred.due && displayTime(inferred.due).slice(0,10)===displayTime(time.due).slice(0,10)){
                    if(/^\d{4}-\d{2}-\d{2}$/.test(time.label) && !/^\d{4}-\d{2}-\d{2}$/.test(inferred.label))return inferred;
                    return {...time,sourceExact:true};
                }
            }
        }
    }
    if(visible.yearUnknown && /至|到|[~～]/.test(element.textContent)){
        const first=element.firstElementChild;
        const start=exactTime(first?.getAttribute('datetime')||first?.title);
        const startText=element.textContent.split(/至|到|[~～]/)[0];
        if(start.due && first?.textContent.trim() && startText.includes(first.textContent.trim()))
            return deadline(start.label+' 至 '+visible.label);
    }
    return visible;
}
function parseTaskDetail(raw,task) {
    const doc=docOf(raw);
    const header=doc.querySelector('.detailsHead, .infoHead');
    const metadata=header || doc.body;
    const fields=metadata.querySelectorAll('span,p,li,dt,dd,label,div');
    const scores=parseScores(doc.body,task);
    let time=null;
    const endInput=doc.querySelector('input#workEndTime,input[name=workEndTime],input#endTime,input[name=endTime],input#deadline,input[name=deadline]');
    const endValue=endInput?.value.trim()||'';
    const precise=exactTime(endValue);
    if(precise.due) time=precise;
    else {
        const candidates=header?[...doc.querySelectorAll('span,p,li,dt,dd,label,div')]:fields;
        const cutoff=/^(?:作答时间|作答時間|作业时间|作業時間|(?:作答|提交|作业|作業)?截止时间|(?:作答|提交|作業)?截止時間|结束时间|結束時間)\s*[:：]?\s*/;
        for(const node of candidates) {
            if(node.closest('.mark_item,.mark_table,.question,.TiMu') && !node.closest('.detailsHead,.infoHead'))continue;
            const text=node.textContent.trim(),prefix=text.match(cutoff);
            if(!prefix)continue;
            let valueNode=node;
            if(prefix[0].length===text.length && node.nextElementSibling)valueNode=node.nextElementSibling;
            else if(!/^\d|剩[余餘]/.test(text.slice(prefix[0].length)))continue;
            // Skip container nodes with unrelated content; the leaf metadata is more reliable.
            if(valueNode===node && node.querySelector('p,li,dt,dd,div'))continue;
            const found=elementDeadline(valueNode);
            if(!found.label)continue;
            if(found.yearUnknown && task.due){
                const year=Number(displayTime(task.due).slice(0,4));
                const nearest=[year-1,year,year+1].map(y=>deadline(y+'-'+found.label)).filter(t=>t.due).sort((a,b)=>Math.abs(a.due-task.due)-Math.abs(b.due-task.due))[0];
                const tolerance=countdownOnly(task)?Math.max(36*3600e3,task.countdownPrecision||0):31*864e5;
                if(nearest && Math.abs(nearest.due-task.due)<=tolerance)Object.assign(found,nearest,{yearUnknown:false});
            }
            // An explicit cutoff is preferable to a time range or an ambiguous countdown.
            if(!time || found.due && (!time.due || countdownOnly(time)))time=found;
            if(found.due && /截止|结束|結束/.test(node.textContent)) {time=found;break;}
        }
    }
    const detailConfirmed=!!(time?.due && !time.yearUnknown && !countdownOnly(time));
    if(!time || !time.due && task.due || countdownOnly(time) && task.due && !countdownOnly(task))time=normalizeCachedTask(task);
    return {...scores,due:time.due||0,label:time.label||'',yearUnknown:!!time.yearUnknown,countdownPrecision:time.countdownPrecision||0,detailConfirmed};
}
function mergeScores(task,result){
    if(result.scoreVersion!==scoreVersion)return;
    if(task.scoreVersion!==scoreVersion){
        delete task.totalScore;delete task.earnedScore;delete task.gradeState;
    }
    task.scoreVersion=scoreVersion;
    if(result.totalScore!=null && !(task.scoreSource==='list'&&Number.isFinite(task.earnedScore)&&result.totalScore<task.earnedScore))task.totalScore=result.totalScore;
    if(!done(task.status)&&task.status || awaitingGrade(task.status) || hiddenGrade(task.status) || ['pending','unpublished'].includes(result.gradeState)){
        delete task.earnedScore;
        task.gradeState=awaitingGrade(task.status)?'pending':hiddenGrade(task.status)?'unpublished':result.gradeState;
    }else if(result.earnedScore!=null){
        if(!Number.isFinite(task.earnedScore)||task.scoreSource!=='list'||result.scoreSource==='list'||result.scoreConfidence>=task.scoreConfidence){
            task.earnedScore=result.earnedScore;task.gradeState='graded';task.scoreSource=result.scoreSource;task.scoreConfidence=result.scoreConfidence;
        }
    }else if(result.scoreSource==='detail' && result.gradeState==='graded' && result.scoreEvidence && task.scoreSource!=='list'){
        // The page says reviewed but no reliable score could be identified.
        delete task.earnedScore;task.gradeState='graded';
    }else if(!Number.isFinite(task.earnedScore)){
        task.gradeState=result.gradeState||task.gradeState;
    }
    if(Number.isFinite(task.earnedScore)&&Number.isFinite(task.totalScore)&&task.earnedScore>task.totalScore)delete task.earnedScore;
}
function mergeTaskDetail(task,result){
    mergeScores(task,result);
    if(!result.label && !result.due)return task;
    if(!result.detailConfirmed && task.detailDue)return task;
    if(!result.detailConfirmed && countdownOnly(result) && task.due && !countdownOnly(task))return task;
    if(result.detailConfirmed){
        // A date-only detail must not discard a more precise time on the same day.
        if(/^\d{4}-\d{2}-\d{2}$/.test(result.label) && task.due && !countdownOnly(task) &&
            displayTime(task.due).slice(0,10)===result.label && !/^\d{4}-\d{2}-\d{2}$/.test(task.label)){
            return task;
        }
        task.detailDue=result.due;task.detailLabel=result.label;
    }
    Object.assign(task,{due:result.due,label:result.label,yearUnknown:result.yearUnknown,countdownPrecision:result.countdownPrecision||0});
    return task;
}
function retainDeadline(task,cached){
    if(!cached)return;
    if(cached.detailDue && (!task.sourceExact || Math.floor(task.due/60000)===Math.floor(cached.detailDue/60000))){
        Object.assign(task,{due:cached.detailDue,label:cached.detailLabel||displayTime(cached.detailDue),detailDue:cached.detailDue,detailLabel:cached.detailLabel||displayTime(cached.detailDue),yearUnknown:false,countdownPrecision:0});
    }else if(countdownOnly(task) && cached.due){
        if(!countdownOnly(cached) || Math.abs(task.due-cached.due)<=Math.max(task.countdownPrecision||60000,cached.countdownPrecision||60000)){
            Object.assign(task,{due:cached.due,label:cached.label,yearUnknown:false,countdownPrecision:cached.countdownPrecision||0});
        }
    }
}
async function readTaskDetail(task,get) {
    if(!task.url || /\/visit\/stucoursemiddle(?:[?#]|$)/.test(task.url)) throw Error('超星没有提供这份作业的详情链接。');
    return parseTaskDetail(await get(task.url),task);
}
async function assignments(c,get,width=1) {
    const middle=docOf(await get(courseUrl(c)));
    const field=id=>middle.getElementById(id)?.value || '';
    if(!field('workEnc')) throw Error('作业入口未识别，可打开课程原页查看。');
    const params={...upper(c),openc:field('openc'),enc:field('workEnc'),stuenc:field('enc'),t:Date.now(),isdisplaytable:2};
    const tasks=new Map();
    const readPage=page=>get(urlFor(mooc+'/mooc-ans/mooc2/work/list',{...params,pageNum:page}));
    function consume(raw,page) {
        const doc=docOf(raw);
        const rows=[...doc.querySelectorAll('li[data]')].filter(el=>el.querySelector('.overHidden2'));
        if(!rows.length && !/暂无作业|暂无数据|没有作业|暂无相关|暂无内容|还没有作业/.test(doc.body.textContent)) throw Error('作业列表未识别。');
        let pages=Number(raw.match(/totalPage\s*:\s*(\d+)/)?.[1]||raw.match(/pageNum\s*:\s*(\d+)/)?.[1]||1);
        for(const li of doc.querySelectorAll('#page li')) {
            if(/^\d+$/.test(li.textContent.trim())) pages=Math.max(pages,Number(li.textContent));
        }
        const before=tasks.size;
        for(const el of rows) {
            const title=el.querySelector('.overHidden2').textContent.trim();
            const status=el.querySelector('.status')?.textContent.trim() || '状态未知';
            const href=taskLink(el.getAttribute('data'),mooc);
            const time=elementDeadline(el.querySelector('.time'));
            const grades=parseScores(el,{status},{list:true});
            tasks.set(href || title,{name:title,status,url:href || courseUrl(c),...time,...grades});
        }
        if(page>1 && tasks.size===before) throw Error('作业翻页结果重复。');
        return pages;
    }
    let pages=consume(await readPage(1),1);
    for(let first=2;first<=pages;){
        const count=Math.min(width,pages-first+1);
        const batch=await Promise.allSettled(Array.from({length:count},(_,i)=>readPage(first+i)));
        for(const result of batch){
            if(result.status==='rejected')throw result.reason;
            pages=Math.max(pages,consume(result.value,first++));
        }
    }
    return [...tasks.values()];
}
async function materials(c,get,width=1) {
    const folders=[{id:'',enc:'',path:''}], seen=new Set(), files=[];
    function readFolder(folder){
        const params={...lower(c),ut:'s'};
        if(folder.id) Object.assign(params,{dataId:folder.id,enc:folder.enc});
        return get(urlFor(materialsApi,params));
    }
    function consume(folder,raw){
        const doc=docOf(raw);
        const entries=doc.querySelectorAll('dt[onclick*="toOpen"]');
        if(!entries.length && !/暂无|没有资料|空文件夹|还没有/.test(doc.body.textContent)) throw Error('资料目录未识别。');
        for(const el of entries) {
            const match=el.getAttribute('onclick').match(/toOpen\s*\(\s*'([^']*)'\s*,\s*'([^']+)'\s*,\s*'?(\d+)'?\s*,(.*)/s);
            if(!match) throw Error('资料条目格式已变化。');
            const [,encoded,type,id,tail]=match, name=decode(encoded);
            const path=folder.path ? folder.path+' / '+name : name;
            if(type==='afolder') {
                const args=tail.match(/'(?:\\.|[^'\\])*'|[^,\s)]+/g)||[];
                if(!seen.has(id)) {
                    seen.add(id);
                    files.push({dir:true,id,name,parentId:folder.id,path:folder.path,full:path});
                    folders.push({id,path,enc:(args[6]||'').replace(/^'|'$/g,'')});
                }
            } else files.push({id,name,type,parentId:folder.id,path:folder.path});
        }
    }
    for(let i=0;i<folders.length;){
        const batch=folders.slice(i,i+width);
        const results=await Promise.allSettled(batch.map(readFolder));
        for(const result of results){
            if(result.status==='rejected')throw result.reason;
            consume(folders[i++],result.value);
        }
    }
    return files;
}

