const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const now = Date.parse('2026-12-15T06:00:00Z');
const source = ['../ui/sync.js', '../AssignmentList.js']
    .map(path => fs.readFileSync(require.resolve(path), 'utf8')).join('\n');

function list(tasks, pending = false, filter = '统计') {
    const saved = {
        'deskPrefs:me': {selected: ['a'], termAnchors: {a: now}},
        deskSettings: {soonDays: 2},
        'courseDesk:me': {time: now - 1000, courses: [
            {key: 'a', name: '数理统计', tasks},
            {key: 'b', name: '已隐藏', tasks: [{name:'other', status:'未交'}]}
        ]}
    };
    const context = {localStorage: {getItem: key => JSON.stringify(saved[key])}};
    const run = vm.runInNewContext(source + '\nassignmentList', context);
    return JSON.parse(JSON.stringify(run('me', pending, filter, now)));
}

test('pending assignments use the workbench deadline, status and selected courses', () => {
    const tasks = [
        {name:'past', status:'未交', due:now - 1},
        {name:'boundary', status:'未提交', due:now},
        {name:'submitted', status:'待批阅'},
        {name:'scored', status:'90分'},
        {name:'future', status:'未开始'},
        {name:'active', status:'未交', due:now+3000, url:'example'},
        {name:'later', status:'未交', due:now+3*864e5},
        {name:'redo', status:'退回重做'},
        {name:'unknown', status:'未交'}
    ];
    const all = list(tasks);
    assert.equal(all.syncedAt, '2026-12-15T05:59:59.000Z');
    assert.deepEqual(all.assignments.map(a => a.group),
        ['expired','expired','submitted','submitted','upcoming','soon','dated','redo','undated']);
    assert.equal(all.assignments[5].url, 'example');
    assert.equal(all.assignments[5].dueAt, '2026-12-15T06:00:03.000Z');
    assert.equal(all.assignments[8].dueAt, null);
    assert.deepEqual(list(tasks,true,'').assignments.map(a => a.title), ['active','later','redo','unknown']);
    assert.equal(list(tasks,false,'').assignments.at(-1).visible, false);
    assert.deepEqual(list(tasks,true,'没有匹配').assignments, []);
});

test('estimated deadlines stay identifiable and unavailable years remain unknown', () => {
    const {assignments} = list([
        {name:'this term', status:'未交', label:'12-18 23:59', yearUnknown:true},
        {name:'other term', status:'未交', label:'04-18 23:59', yearUnknown:true},
        {name:'countdown', status:'未交', label:'同步时剩余3天', due:now+3*864e5}
    ]);
    assert.equal(assignments[0].dueAt, '2026-12-18T15:59:00.000Z');
    assert.equal(assignments[0].estimated, true);
    assert.equal(assignments[1].dueAt, null);
    assert.equal(assignments[1].deadline, '04-18 23:59');
    assert.equal(assignments[2].estimated, true);
});
