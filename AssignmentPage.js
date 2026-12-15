// Executed in the main homework document. Arguments arrive by value through
// WebView2, and only the save operation ever receives a populated FileList.
async function assignmentPage(action, plan, paste) {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    function fail(code, error, questionId) {
        throw Object.assign(new Error(error), {code, questionId});
    }
    async function until(test, timeout, code, message, id) {
        const end = Date.now() + timeout;
        while (!test()) {
            if (Date.now() >= end) fail(code, message, id);
            await wait(100);
        }
    }
    const field = name => document.getElementById(name)?.value || '';
    const title = () => document.querySelector('.mark_title')?.innerText.trim();
    const questions = () => Array.from(document.querySelectorAll('.questionLi'));
    const questionId = q => q.getAttribute('data');
    const editor = q => Object.values(window.UE?.instants || {}).find(e => e?.iframe && q.contains(e.iframe));
    const supported = q => q.getAttribute('typename') === '简答题' && field('answertype' + questionId(q)) === '4';
    const ready = q => editor(q)?.isReady && editor(q).body;
    const normalized = text => text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
    const imageInfo = img => ({
        url: img.currentSrc || img.src, width: img.naturalWidth, height: img.naturalHeight,
        loaded: !!(img.complete && img.naturalWidth && img.naturalHeight)
    });
    function answer(q) {
        if (!ready(q)) return null;
        const e = editor(q);
        return {
            empty: !e.getContent().trim() && !e.body.querySelector('img,iframe,audio,video,object,a,table') &&
                !normalized(e.body.innerText),
            text: normalized(e.body.innerText),
            images: Array.from(e.body.querySelectorAll('img'), imageInfo)
        };
    }
    function writable() {
        const form = document.getElementById('submitForm');
        return location.origin === 'https://mooc1.chaoxing.com' && location.pathname === '/mooc-ans/mooc2/work/dowork' &&
            !!document.querySelector('a[onclick="saveWork();"]') && typeof window.saveWork === 'function' &&
            form?.method === 'post' && form.action.split('?')[0] === location.origin + '/mooc-ans/work/addStudentWorkNewWeb';
    }
    function inspect(rows) {
        const ids = rows.map(questionId);
        const editable = writable();
        const canDraft = editable && rows.every(q => supported(q) && answer(q)?.empty) &&
            new Set(ids).size === rows.length && [field('workId'), field('answerId'), ...ids].every(id => /^\d+$/.test(id)) &&
            new URL(plan.url).pathname === '/mooc-ans/mooc2/work/task';
        return {
            ok: true, title: title(), info: document.querySelector('.infoHead')?.innerText.trim() || '',
            status: document.querySelector('.work-unsubmitted-label')?.innerText.trim() || null,
            workId: field('workId'), editable, canDraft,
            questions: rows.map((q, index) => {
                const stem = q.querySelector('.mark_name, h3');
                return {
                    number: index + 1, id: questionId(q), type: q.getAttribute('typename'),
                    text: stem?.innerText.trim() || '',
                    images: Array.from(stem?.querySelectorAll('img') || [], imageInfo),
                    answer: answer(q)
                };
            }),
            draftTemplate: canDraft ? {
                url: plan.url, title: title(), workId: field('workId'), answerId: field('answerId'),
                answers: rows.map(q => ({id: questionId(q)}))
            } : null
        };
    }
    function validate(rows) {
        if (!writable()) fail('not_editable', '未找到可暂存的作业页。');
        const url = new URL(plan.url);
        if (title() !== plan.title || field('workId') !== plan.workId || field('answerId') !== plan.answerId ||
            !['courseId', 'classId', 'workId'].every(key => field(key) && field(key) === url.searchParams.get(key)
                && url.searchParams.getAll(key).length === 1))
            fail('wrong_assignment', '课程、班级、作业或作答记录不匹配。');
        const ids = new Set(rows.map(questionId));
        if (ids.size !== rows.length || rows.length !== plan.answers.length ||
            new Set(plan.answers.map(a => a.id)).size !== rows.length || plan.answers.some(a => !ids.has(a.id)))
            fail('wrong_questions', '题目 ID 或题数不匹配，请重新读题。');
        for (const q of rows) {
            if (!supported(q) || !ready(q)) fail('unsupported_question', '仅支持已就绪的简答题编辑器。', questionId(q));
        }
    }
    function requireEmpty(q) {
        if (!answer(q)?.empty) fail('draft_exists', '已有作答内容，已停止以避免覆盖。', questionId(q));
    }
    async function compare(q, entry) {
        const id = entry.id;
        await until(() => {
            const imgs = editor(q).body.querySelectorAll('img');
            return imgs.length === entry.images.length && Array.from(imgs).every(i => i.complete && i.naturalWidth);
        }, 20000, 'image_timeout', '等待答案图片加载超时。', id);
        const current = answer(q);
        if (current.text !== normalized(entry.text || '')) fail('text_mismatch', '答案文字不一致。', id);
        for (const [i, image] of current.images.entries()) {
            const wanted = entry.images[i], url = new URL(image.url);
            if (!image.loaded || url.protocol !== 'https:' || !/(^|\.)chaoxing\.com$/i.test(url.hostname) ||
                image.width !== wanted.width || image.height !== wanted.height ||
                (wanted.url && wanted.url.split('?')[0] !== image.url.split('?')[0]))
                fail('image_mismatch', '答案图片来源、顺序或尺寸不一致。', id);
        }
        return {id, text: current.text, images: current.images};
    }
    async function fill(q, entry) {
        requireEmpty(q);
        const e = editor(q);
        if (entry.text) {
            const block = document.createElement('p');
            for (const [i, line] of entry.text.split('\n').entries()) {
                if (i) block.append(document.createElement('br'));
                block.append(document.createTextNode(line.replace(/ {2,}/g, spaces => '\u00a0'.repeat(spaces.length))));
            }
            e.setContent(block.outerHTML);
        }
        for (const [i, image] of entry.images.entries()) {
            e.focus(true);
            await until(() => document.activeElement === e.iframe, 4000, 'focus_failed', '无法定位答题框。', entry.id);
            const message = await paste.call({files: [files[image.index]]});
            if (message) fail('upload_failed', message, entry.id);
            await until(() => {
                const imgs = e.body.querySelectorAll('img');
                return imgs.length === i + 1 && imgs[i].complete && imgs[i].naturalWidth &&
                    imgs[i].src.startsWith('https://');
            }, 20000, 'image_timeout', '等待上传的图片加载超时。', entry.id);
        }
    }
    const files = this.files;
    try {
        await until(() => title() && questions().length, 5000, 'unsupported_page',
            '未识别作答页，请检查登录状态或改用 --read-assignment。');
        const rows = questions();
        if (writable()) await until(() => rows.every(q => !supported(q) || ready(q)),
            12000, 'editor_timeout', '等待答题框初始化超时。');
        if (action === 'inspect') return inspect(rows);
        validate(rows);
        const entries = plan.answers.map(a => [rows.find(q => questionId(q) === a.id), a]);
        if (action === 'verify') {
            for (const [q, entry] of entries) await compare(q, entry);
            return {ok: true, saved: true, verified: true, title: title(), workId: plan.workId,
                answers: plan.answers.map(a => ({id: a.id, imageCount: a.images.length, hasText: !!a.text}))};
        }
        for (const q of rows) requireEmpty(q);
        if (action === 'check') return {ok: true, saved: false, title: title(), questionCount: rows.length};
        if (action !== 'save') fail('invalid_input', '未知操作。');
        for (const [, entry] of entries) {
            for (const image of entry.images) {
                if (files[image.index]?.size !== image.size) fail('invalid_image', '图片已变化。', entry.id);
            }
        }
        for (const [q, entry] of entries) await fill(q, entry);
        await until(() => !window.saveLock, 6000, 'busy', '作业正在保存。');
        const current = questions();
        validate(current);
        if (rows.some((q,i) => q !== current[i])) fail('wrong_questions', '作答期间题目发生了变化。');
        const answers = [];
        for (const [q, entry] of entries) answers.push(await compare(q, entry));
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Object.assign(new Error('暂存回调超时，请重新读题核对。'),
                {code: 'save_unknown'})), 25000);
            if (window.saveLock) fail('busy', '作业正在保存。');
            window.saveWork({
                success() { clearTimeout(timer); resolve(); },
                failure(data) { clearTimeout(timer); reject(Object.assign(new Error(data?.msg || '暂存失败。'),
                    {code: 'save_failed'})); }
            });
        });
        return {ok: true, answers};
    } catch (e) {
        return {ok: false, code: e.code || 'page_error', error: e.message, questionId: e.questionId};
    }
}
