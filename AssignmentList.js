// Runs on desk.local with the same deadline and status helpers as the workbench.
function assignmentList(account, pendingOnly, courseFilter, now = Date.now()) {
    function read(key) {
        try { return JSON.parse(localStorage.getItem(key)) || {}; }
        catch { return {}; }
    }
    const saved = read('courseDesk:' + account);
    if (!Array.isArray(saved.courses)) return null;
    const prefs = read('deskPrefs:' + account), settings = read('deskSettings');
    const assignments = [];
    for (const course of saved.courses) {
        if (!course?.name || !Array.isArray(course.tasks) || !course.name.includes(courseFilter)) continue;
        const visible = !Array.isArray(prefs.selected) || prefs.selected.includes(course.key);
        if (pendingOnly && !visible) continue;
        const anchor = prefs.termAnchors ? prefs.termAnchors[course.key]
            : Array.isArray(prefs.selected) && visible && (saved.time || now);
        for (const raw of course.tasks) {
            if (!raw?.name) continue;
            const task = semesterDeadline(normalizeCachedTask(raw), anchor, settings.firstMonth, settings.secondMonth);
            const group = taskCategory(task, now, settings.soonDays ?? 7);
            const pending = pendingCategory(group);
            if (pendingOnly && !pending) continue;
            const due = Number.isFinite(task.due) && task.due > 0 ? task.due : null;
            assignments.push({
                course: course.name, title: task.name, status: task.status, url: task.url,
                group, pending, visible, dueAt: due ? new Date(due).toISOString() : null,
                deadline: task.label || null, estimated: !!(task.semesterEstimate || countdownOnly(task))
            });
        }
    }
    return {ok: true, syncedAt: saved.time ? new Date(saved.time).toISOString() : null, assignments};
}
